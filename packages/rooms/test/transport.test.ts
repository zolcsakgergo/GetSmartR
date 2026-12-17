import { describe, expect, it } from "vitest";
import {
  BroadcastConnector,
  ConnectError,
  type Frame,
  HostSession,
  MemoryNetwork,
  PlayerSession,
  RelayConnector,
} from "../src/index.ts";
import { until } from "./helpers.ts";

// Intent: GETS-2 spec "One transport interface with three implementations: relay, in-memory, BroadcastChannel".
async function exchange(connector: ReturnType<MemoryNetwork["connector"]>, code: string) {
  const host = await connector.claim(code, "token-token-token-1", "pub");
  const kid = await connector.join(code);
  const atHost: Frame[] = [];
  const atKid: Frame[] = [];
  host.listen({ frame: (f) => atHost.push(f), peer: () => {}, closed: () => {} });
  kid.listen({ frame: (f) => atKid.push(f), peer: () => {}, closed: () => {} });
  kid.send({ to: 0, k: "r", ct: "abc" });
  host.send({ to: 255, k: "r", ct: "def" });
  await until(() => atHost.length > 0 && atKid.length > 0);
  return { host, kid, atHost, atKid };
}

describe("transports", () => {
  it("in memory: moves a frame each way with the sender stamped, and refuses a kid with no room", async () => {
    const net = new MemoryNetwork();
    const { atHost, atKid, kid } = await exchange(net.connector(), "ABC234");
    expect(atHost[0]).toMatchObject({ from: kid.slot, to: 0, ct: "abc" });
    expect(atKid[0]).toMatchObject({ from: 0, to: 255, ct: "def" });
    await expect(net.connector().join("ZZZ999")).rejects.toMatchObject({ reason: "no-room" });
  });

  it("BroadcastChannel: carries the same exchange between two connectors in one process", async () => {
    const host = new BroadcastConnector();
    const hostLink = await host.claim("BCAST2", "token-token-token-1", "pub");
    const atHost: Frame[] = [];
    hostLink.listen({ frame: (f) => atHost.push(f), peer: () => {}, closed: () => {} });
    const kid = await new BroadcastConnector().join("BCAST2");
    const atKid: Frame[] = [];
    kid.listen({ frame: (f) => atKid.push(f), peer: () => {}, closed: () => {} });
    kid.send({ to: 0, k: "r", ct: "abc" });
    hostLink.send({ to: 255, k: "r", ct: "def" });
    await until(() => atHost.length > 0 && atKid.length > 0);
    expect(atHost[0]).toMatchObject({ from: 1, ct: "abc" });
    expect(atKid[0]).toMatchObject({ from: 0, ct: "def" });
    expect(kid.hostPub).toBe("pub");
    kid.close();
    hostLink.close();
  });

  it("BroadcastChannel: a kid with no host in the tab group gives up with no-room", async () => {
    await expect(new BroadcastConnector().join("NOHOST")).rejects.toBeInstanceOf(ConnectError);
  }, 5000);

  it("BroadcastChannel: runs a full room, joined by code", async () => {
    const connector = new BroadcastConnector();
    const host = await HostSession.create({ connector, tickMs: 20 });
    const kid = await PlayerSession.join({ connector: new BroadcastConnector(), code: host.code });
    await until(() => Object.keys(host.current.players).length === 1);
    host.admitAll();
    await until(() => kid.current.phase === "lobby");
    await host.endRoom();
    kid.leave();
  });

  it("relay: reports why a socket was refused, from the close reason", async () => {
    class FakeSocket {
      static last: FakeSocket;
      onclose: ((e: { reason: string }) => void) | null = null;
      onmessage: unknown = null;
      onerror: unknown = null;
      constructor(readonly url: string) {
        FakeSocket.last = this;
        queueMicrotask(() => this.onclose?.({ reason: "taken" }));
      }
      send() {}
      close() {}
    }
    const c = new RelayConnector("wss://relay.example/", FakeSocket as unknown as typeof WebSocket);
    await expect(c.claim("ABC234", "token-token-token-1", "pub")).rejects.toMatchObject({
      reason: "taken",
    });
    expect(FakeSocket.last.url).toBe(
      "wss://relay.example/room/ABC234?role=host&token=token-token-token-1&pub=pub",
    );
  });
});
