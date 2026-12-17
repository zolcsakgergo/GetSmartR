import { BroadcastConnector, RelayConnector, type RoomConnector } from "@getsmartr/rooms";

/** The relay is the one origin the page talks to; `?transport=broadcast` swaps in same-computer tabs for development. */
export const relayUrl: string = import.meta.env.VITE_RELAY_URL ?? "ws://localhost:8787";

export function connector(): RoomConnector {
  return new URLSearchParams(location.search).get("transport") === "broadcast"
    ? new BroadcastConnector()
    : new RelayConnector(relayUrl);
}
