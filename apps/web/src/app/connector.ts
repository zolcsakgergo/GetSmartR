import { RelayConnector, type RoomConnector } from "@getsmartr/rooms";

/** The relay sits on the page's own origin under /arena (the dev server proxies it), so one origin serves both. */
export const relayUrl = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/arena`;

/** `?transport=broadcast` is a local development alternative to running the relay. */
export function connector(): RoomConnector {
  if (
    !(import.meta.env.DEV || import.meta.env.MODE === "e2e") ||
    new URLSearchParams(location.search).get("transport") !== "broadcast"
  ) {
    return new RelayConnector(relayUrl);
  }
  const broadcast = () =>
    import("@getsmartr/rooms/broadcast").then((m) => new m.BroadcastConnector());
  return {
    claim: async (code, hostToken, hostPub) => (await broadcast()).claim(code, hostToken, hostPub),
    join: async (code) => (await broadcast()).join(code),
  };
}
