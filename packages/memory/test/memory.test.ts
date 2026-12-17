import { describe, expect, it } from "vitest";
import { createBrowserMemory, NAMESPACE, type StorageLike } from "../src/index.ts";

function fakeStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
    get length() {
      return data.size;
    },
    key: (i) => [...data.keys()][i] ?? null,
  };
}

describe("BrowserMemory", () => {
  it("writes only under the versioned gsr:v1: namespace", () => {
    const store = fakeStorage();
    const memory = createBrowserMemory(store);
    memory.set("name", "Brave Otter");
    memory.set("learner", { answered: 3 });
    expect(NAMESPACE).toBe("gsr:v1:");
    expect([...store.data.keys()].sort()).toEqual(["gsr:v1:learner", "gsr:v1:name"]);
    expect(memory.get("name")).toBe("Brave Otter");
    expect(memory.get("learner")).toEqual({ answered: 3 });
  });

  it("Forget me removes every gsr: key, any version, and leaves other sites' keys alone", () => {
    const store = fakeStorage();
    store.setItem("gsr:v0:old", "1");
    store.setItem("unrelated", "keep");
    const memory = createBrowserMemory(store);
    memory.set("name", "Swift Panda");
    memory.set("hostSnapshot", { code: "ABC234" });
    memory.forgetMe();
    expect([...store.data.keys()]).toEqual(["unrelated"]);
    expect(memory.get("name")).toBeUndefined();
  });

  it("drops a damaged value instead of trusting it", () => {
    const store = fakeStorage();
    store.setItem("gsr:v1:name", "{not json");
    const memory = createBrowserMemory(store);
    expect(memory.get("name")).toBeUndefined();
    expect(store.data.has("gsr:v1:name")).toBe(false);
  });

  it("survives blocked storage by keeping values in the page's RAM only", () => {
    const blocked: StorageLike = {
      getItem() {
        throw new Error("blocked");
      },
      setItem() {
        throw new Error("blocked");
      },
      removeItem() {
        throw new Error("blocked");
      },
      length: 0,
      key: () => null,
    };
    const memory = createBrowserMemory(blocked);
    expect(() => memory.set("name", "x")).not.toThrow();
    expect(memory.get("name")).toBeUndefined();
    expect(() => memory.forgetMe()).not.toThrow();
  });

  it("falls back to RAM when the browser has no sessionStorage", () => {
    const memory = createBrowserMemory(null);
    memory.set("avatar", "otter");
    expect(memory.get("avatar")).toBe("otter");
    memory.forgetMe();
    expect(memory.get("avatar")).toBeUndefined();
  });
});
