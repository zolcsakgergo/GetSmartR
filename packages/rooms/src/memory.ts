import { type HubOptions, type Port, type Refusal, RoomHub } from "./hub.ts";
import {
  CallbackPort,
  ConnectError,
  LinkCore,
  type RoomConnector,
  type RoomLink,
} from "./transport.ts";

// Kept out of the package's main entry: with its hub it would count against the size of code no page runs.
/** Connects to a hub held in this page's memory. For tests and for simulating a relay without a server. */
export class MemoryNetwork {
  readonly #rooms = new Map<string, RoomHub>();
  readonly #hubOptions: Partial<HubOptions>;
  constructor(hubOptions: Partial<HubOptions> = {}) {
    this.#hubOptions = hubOptions;
  }

  hub(code: string): RoomHub | undefined {
    return this.#rooms.get(code);
  }

  connector(): RoomConnector {
    return {
      claim: (code, token, pub, resume = false) =>
        this.#connect(code, (hub, port) => hub.claimHost(token, pub, port, resume), !resume),
      join: (code) => this.#connect(code, (hub, port) => hub.joinPlayer(port), false),
    };
  }

  async #connect(
    code: string,
    enter: (hub: RoomHub, port: Port) => { slot: number } | { refused: Refusal },
    create: boolean,
  ): Promise<RoomLink> {
    let hub = this.#rooms.get(code);
    if (!hub || hub.closed) {
      if (!create) throw new ConnectError("no-room");
      hub = new RoomHub(this.#hubOptions);
      const created = hub;
      hub.onEnd = () => {
        if (this.#rooms.get(code) === created) this.#rooms.delete(code);
      };
      this.#rooms.set(code, hub);
    }
    const h = hub;
    let slot = -1;
    const link: LinkCore = new LinkCore(
      (text) => queueMicrotask(() => h.receive(slot, port, text)),
      () => queueMicrotask(() => h.disconnect(slot, port)),
    );
    const port = new CallbackPort(
      (text) => link.receiveText(text),
      (why) => link.carrierGone(why),
    );
    const result = enter(h, port);
    if ("refused" in result) throw new ConnectError(result.refused);
    slot = result.slot;
    await Promise.resolve();
    await Promise.resolve();
    return link;
  }
}
