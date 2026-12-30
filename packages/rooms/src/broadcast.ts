import { type HubOptions, type Port, type Refusal, RoomHub } from "./hub.ts";
import {
  CallbackPort,
  ConnectError,
  LinkCore,
  type RoomConnector,
  type RoomLink,
} from "./transport.ts";

interface Wire {
  kind: "connect" | "up" | "down" | "bye";
  cid: string;
  text?: string;
}

/**
 * Several tabs on one computer, for development: the host's tab runs the hub and the other tabs reach it over a
 * BroadcastChannel. It does not survive a host reload, since the hub lives in the host's page.
 */
export class BroadcastConnector implements RoomConnector {
  readonly #hubOptions: Partial<HubOptions>;
  constructor(hubOptions: Partial<HubOptions> = {}) {
    this.#hubOptions = hubOptions;
  }

  async claim(code: string, token: string, pub: string): Promise<RoomLink> {
    const hub = new RoomHub(this.#hubOptions);
    const channel = new BroadcastChannel(`gsr-room-${code}`);
    const remotes = new Map<string, { port: Port; slot: number }>();
    hub.onEnd = () => channel.close();
    channel.onmessage = (e: MessageEvent<Wire>) => {
      const m = e.data;
      if (m.kind === "connect") {
        const port: Port = {
          send: (text) => channel.postMessage({ kind: "down", cid: m.cid, text } satisfies Wire),
          close: () => channel.postMessage({ kind: "bye", cid: m.cid } satisfies Wire),
        };
        const r = hub.joinPlayer(port);
        if ("slot" in r) remotes.set(m.cid, { port, slot: r.slot });
        else channel.postMessage({ kind: "bye", cid: m.cid, text: r.refused } satisfies Wire);
      } else if (m.kind === "up") {
        const r = remotes.get(m.cid);
        if (r && m.text !== undefined) hub.receive(r.slot, r.port, m.text);
      } else if (m.kind === "bye") {
        const r = remotes.get(m.cid);
        if (r) {
          remotes.delete(m.cid);
          hub.disconnect(r.slot, r.port);
        }
      }
    };
    // The host's own seat is local: it talks to the same hub through a port, not through the channel.
    let slot = -1;
    const link: LinkCore = new LinkCore(
      (text) => queueMicrotask(() => hub.receive(slot, port, text)),
      () => queueMicrotask(() => hub.disconnect(slot, port)),
    );
    const port = new CallbackPort(
      (text) => link.receiveText(text),
      () => link.carrierGone(),
    );
    const r = hub.claimHost(token, pub, port);
    if ("refused" in r) throw new ConnectError(r.refused);
    slot = r.slot;
    await Promise.resolve();
    await Promise.resolve();
    return link;
  }

  join(code: string): Promise<RoomLink> {
    return new Promise((resolve, reject) => {
      const cid = crypto.randomUUID();
      const channel = new BroadcastChannel(`gsr-room-${code}`);
      let opened = false;
      const link = new LinkCore(
        (text) => channel.postMessage({ kind: "up", cid, text } satisfies Wire),
        () => {
          channel.postMessage({ kind: "bye", cid } satisfies Wire);
          channel.close();
        },
      );
      const timer = setTimeout(() => {
        channel.close();
        reject(new ConnectError("no-room"));
      }, 1500);
      channel.onmessage = (e: MessageEvent<Wire>) => {
        const m = e.data;
        if (m.cid !== cid) return;
        if (m.kind === "down" && m.text !== undefined) {
          if (link.receiveText(m.text) && !opened) {
            opened = true;
            clearTimeout(timer);
            resolve(link);
          }
        } else if (m.kind === "bye") {
          clearTimeout(timer);
          if (opened) link.carrierGone();
          else reject(new ConnectError((m.text as Refusal | undefined) ?? "unreachable"));
        }
      };
      channel.postMessage({ kind: "connect", cid } satisfies Wire);
    });
  }
}
