import { DurableObject } from "cloudflare:workers";
import { CODE_ALPHABET, CODE_LENGTH } from "@getsmartr/rooms/codes";
import { type HubOptions, type Port, type Refusal, RoomHub } from "@getsmartr/rooms/hub";

/**
 * The relay: one Durable Object per room code, created in the EU jurisdiction, holding only the live sockets
 * of that room in memory. It never calls the storage API (no alarm either, since alarms are stored: timers are
 * plain timers, and a room's sockets keep the object alive), logs nothing and sees only sealed frames.
 *
 * It shares one Worker, and so one origin, with the static pages: the Worker runs first for `/arena/*`
 * (see wrangler.jsonc). Any other path is answered from the built assets when a file exists; a path with no
 * file reaches this code and gets a 404.
 *
 * A deploy defers updating running rooms (code_update_strategy), which Cloudflare applies on a best-effort
 * basis, so a room can outlive a deploy on the old code while new rooms start on the new one: keep relay
 * frames compatible across one deploy.
 */

export interface Env {
  ROOMS: DurableObjectNamespace<RoomDO>;
  ASSETS: Fetcher;
  /** Comma-separated origins allowed to open a socket besides the Worker's own origin. */
  ALLOWED_ORIGINS?: string;
  /** "1" on a developer's machine only: the local runtime cannot pin a jurisdiction, so rooms are unpinned there. Says nothing about origins. */
  LOCAL_DEV?: string;
  /** Test-only overrides of the room timers, in milliseconds. */
  HOST_GRACE_MS?: string;
  MAX_LIFE_MS?: string;
}

/** Name of the one Durable Object that only reports where it lives. Room codes are six upper-case symbols, so it cannot collide with one. */
const HEALTH_OBJECT = "health";

const CODE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);

/** Every room lives in the EU jurisdiction unless LOCAL_DEV says this is a developer's machine. */
export function roomNamespace(
  env: Pick<Env, "ROOMS" | "LOCAL_DEV">,
): DurableObjectNamespace<RoomDO> {
  return env.LOCAL_DEV === "1" ? env.ROOMS : env.ROOMS.jurisdiction("eu");
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/") {
      const page = await env.ASSETS.fetch(request);
      return new HTMLRewriter()
        .on('meta[property="og:image"]', {
          element(el) {
            el.setAttribute("content", url.origin + el.getAttribute("content"));
          },
        })
        .transform(page);
    }
    if (url.pathname === "/arena/health") {
      const ns = roomNamespace(env);
      return ns.get(ns.idFromName(HEALTH_OBJECT)).fetch(request);
    }
    const match = /^\/arena\/room\/([A-Z0-9]+)$/.exec(url.pathname);
    if (!match || !CODE.test(match[1] as string)) return new Response("Not found", { status: 404 });
    if (request.headers.get("Upgrade") !== "websocket")
      return new Response("Expected a WebSocket", { status: 426 });
    const configured = (env.ALLOWED_ORIGINS ?? "")
      .split(",")
      .map((o) => o.trim())
      .filter(Boolean);
    // Preview addresses change with every pull request, so the page's own origin is always allowed rather
    // than listed; ALLOWED_ORIGINS adds origins, such as the Vite dev server that proxies to a local relay.
    if (![url.origin, ...configured].includes(request.headers.get("Origin") ?? "")) {
      return new Response("Forbidden", { status: 403 });
    }
    const ns = roomNamespace(env);
    return ns.get(ns.idFromName(match[1] as string)).fetch(request);
  },
} satisfies ExportedHandler<Env>;

const num = (v: string | undefined): number | undefined =>
  v === undefined || v === "" ? undefined : Number(v);

export class RoomDO extends DurableObject<Env> {
  private hub: RoomHub | null = null;

  private current(): RoomHub {
    if (this.hub && !this.hub.closed) return this.hub;
    const opts: Partial<HubOptions> = {};
    const grace = num(this.env.HOST_GRACE_MS);
    const life = num(this.env.MAX_LIFE_MS);
    if (grace !== undefined) opts.hostGraceMs = grace;
    if (life !== undefined) opts.maxLifeMs = life;
    this.hub = new RoomHub(opts);
    return this.hub;
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/arena/health") {
      // Only where this object lives: undefined (null in JSON) on a developer's machine, "eu" once deployed.
      return Response.json({ jurisdiction: this.ctx.id.jurisdiction ?? null });
    }
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();
    const port: Port = {
      send: (text) => {
        try {
          server.send(text);
        } catch {
          // The socket is already gone; its close handler tidies up.
        }
      },
      close: (code, reason) => {
        try {
          server.close(code, reason);
        } catch {
          // Already closed.
        }
      },
    };
    const refuse = (reason: Refusal) => port.close(reason === "full" ? 4003 : 4004, reason);
    const hub = this.current();
    const role = url.searchParams.get("role");
    const token = url.searchParams.get("token") ?? "";
    const pub = url.searchParams.get("pub") ?? "";
    let slot = -1;
    if (
      role === "host" &&
      token.length >= 16 &&
      token.length <= 128 &&
      pub.length > 0 &&
      pub.length <= 128
    ) {
      const r = hub.claimHost(token, pub, port, url.searchParams.get("resume") === "1");
      if ("refused" in r) refuse(r.refused);
      else slot = r.slot;
    } else if (role === "player") {
      const r = hub.joinPlayer(port);
      if ("refused" in r) refuse(r.refused);
      else slot = r.slot;
    } else {
      port.close(1008, "bad-request");
    }
    if (slot >= 0) {
      server.addEventListener("message", (e) => {
        if (typeof e.data === "string") hub.receive(slot, port, e.data);
        else port.close(1003, "format");
      });
      server.addEventListener("close", () => hub.disconnect(slot, port));
      server.addEventListener("error", () => hub.disconnect(slot, port));
    }
    return new Response(null, { status: 101, webSocket: client });
  }
}
