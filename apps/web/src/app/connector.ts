import { RelayConnector, type RoomConnector } from "@getsmartr/rooms";

/** The relay sits on the page's own origin under /arena (the dev server proxies it), so one origin serves both. */
export const relayUrl = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/arena`;

/**
 * `?transport=broadcast` swaps in same-computer tabs for development. Its code is loaded only when that switch is in
 * the address, so children's first load does not carry it.
 */
export function connector(): RoomConnector {
  if (new URLSearchParams(location.search).get("transport") !== "broadcast")
    return new RelayConnector(relayUrl);
  const broadcast = () =>
    import("@getsmartr/rooms/broadcast").then((m) => new m.BroadcastConnector());
  return {
    claim: async (code, hostToken, hostPub) => (await broadcast()).claim(code, hostToken, hostPub),
    join: async (code) => (await broadcast()).join(code),
  };
}
