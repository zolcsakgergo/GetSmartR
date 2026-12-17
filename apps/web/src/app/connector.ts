import { BroadcastConnector, RelayConnector, type RoomConnector } from "@getsmartr/rooms";

/** The relay sits on the page's own origin under /arena (the dev server proxies it), so one origin serves both. */
export const relayUrl = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/arena`;

/** `?transport=broadcast` swaps in same-computer tabs for development. */
export function connector(): RoomConnector {
  return new URLSearchParams(location.search).get("transport") === "broadcast"
    ? new BroadcastConnector()
    : new RelayConnector(relayUrl);
}
