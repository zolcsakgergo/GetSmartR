/**
 * The only place the app keeps anything on a device. Everything lives in sessionStorage, which the
 * browser wipes when the tab closes, under one versioned namespace so "Forget me" can find all of it.
 */

export const NAMESPACE = "gsr:v1:";

/** The parts of the DOM Storage interface the app uses. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly length: number;
  key(index: number): string | null;
}

export interface MemoryShape {
  name: string;
  avatar: string;
  /** The page language the kid picked; the same tab keeps it across reloads. */
  lang: "en" | "hu";
  /** Per-skill ratings and warm-up state, as produced by the core learner. */
  learner: unknown;
  /** Highest unlocked Detective mission for each colour in this tab. */
  detectiveProgress: Partial<
    Record<"red" | "blue" | "gold" | "orange" | "green" | "silver", number>
  >;
  /** Games finished alone in this tab, each shown with a star. */
  stamps: string[];
  /** Token a player uses to rejoin a room from this tab. */
  rejoinToken: string;
  /** Host's room snapshot, kept so a reload can reclaim the room. */
  hostSnapshot: unknown;
  /** What the teacher had chosen for the next round, so a reload keeps it. */
  hostSetup: unknown;
  /** When the next knockout round starts by itself, and after which round of which room. */
  cupNext: [round: string, at: number];
}

export type MemoryKey = keyof MemoryShape;

export interface BrowserMemory {
  get<K extends MemoryKey>(key: K): MemoryShape[K] | undefined;
  set<K extends MemoryKey>(key: K, value: MemoryShape[K]): void;
  remove(key: MemoryKey): void;
  /** Wipes everything this app ever wrote on this tab. */
  forgetMe(): void;
}

function tabStorage(): StorageLike | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    // Browsers can throw on access when storage is blocked.
    return null;
  }
}

function fallbackStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
  };
}

/**
 * Creates the tab memory. When the browser blocks sessionStorage it keeps values in the page's own
 * RAM instead, which is even shorter-lived, so the game still works.
 */
export function createBrowserMemory(storage: StorageLike | null = tabStorage()): BrowserMemory {
  const store = storage ?? fallbackStorage();
  const fullKey = (key: MemoryKey) => `${NAMESPACE}${key}`;
  const memory: BrowserMemory = {
    get(key) {
      let raw: string | null;
      try {
        raw = store.getItem(fullKey(key));
      } catch {
        return undefined;
      }
      if (raw === null) return undefined;
      try {
        return JSON.parse(raw);
      } catch {
        // A damaged value is dropped rather than trusted.
        memory.remove(key);
        return undefined;
      }
    },
    set(key, value) {
      try {
        store.setItem(fullKey(key), JSON.stringify(value));
      } catch {
        // Quota or blocked storage: this value is simply not kept.
      }
    },
    remove(key) {
      try {
        store.removeItem(fullKey(key));
      } catch {
        // Nothing to remove from.
      }
    },
    forgetMe() {
      try {
        const doomed: string[] = [];
        for (let i = 0; i < store.length; i++) {
          const k = store.key(i);
          // Any "gsr:" key goes, including ones left by another version of the app.
          if (k?.startsWith("gsr:")) doomed.push(k);
        }
        for (const k of doomed) store.removeItem(k);
      } catch {
        // Nothing to wipe.
      }
    },
  };
  return memory;
}
