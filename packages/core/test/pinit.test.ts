import { describe, expect, it } from "vitest";
import {
  actPinIt,
  defaultCatalog,
  initPinIt,
  nextPinIt,
  PIN_LINES,
  PIN_THROWS,
  pinItView,
  pinLevel,
  pinPosition,
  pinStars,
  pinTarget,
} from "../src/index.ts";

const config = { seed: "harbour", playerId: "p1", level: 1 };

/** GETS-32 spec: within 2 of 100 earns 3 stars, within 5 earns 2, within 10 earns 1. */
describe("Pin It stars", () => {
  it("gives 3, 2, 1 stars within 2%, 5% and 10% of the line and none beyond", () => {
    const at = 370;
    expect(pinStars(at, at)).toBe(3);
    expect(pinStars(at + 20, at)).toBe(3);
    expect(pinStars(at - 21, at)).toBe(2);
    expect(pinStars(at + 50, at)).toBe(2);
    expect(pinStars(at + 51, at)).toBe(1);
    expect(pinStars(at - 100, at)).toBe(1);
    expect(pinStars(at + 101, at)).toBe(0);
  });

  it("scores a throw on the 0 to 100 line: pinning 40 for 37 is 3 away, which earns 2 stars", () => {
    let s = initPinIt(config);
    const target = nextPinIt(s);
    expect(target).not.toBeNull();
    const line = PIN_LINES[1] as { min: number; max: number };
    // The pin sits 3 units (30 thousandths) from the target, whatever the target is.
    const at = pinPosition(s.config, target as { value: number });
    const pin = at + 30 > 1000 ? at - 30 : at + 30;
    s = actPinIt(s, { kind: "pin", pin });
    expect(line.max - line.min).toBe(100);
    expect(s.throws[0]?.stars).toBe(2);
    expect(s.stars).toBe(2);
  });
});

describe("Pin It targets", () => {
  it("deals the same ten targets to anyone with the same seed and line", () => {
    const a = Array.from({ length: PIN_THROWS }, (_, i) => pinTarget(config, i));
    const b = Array.from({ length: PIN_THROWS }, (_, i) =>
      pinTarget({ ...config, playerId: "p2" }, i),
    );
    expect(a).toEqual(b);
    expect(new Set(a.map((t) => t.value)).size).toBeGreaterThan(5);
  });

  it("keeps every target on its line, whole numbers except on the 0 to 1 line", () => {
    for (let level = 0; level < PIN_LINES.length; level++) {
      const line = PIN_LINES[level] as { min: number; max: number };
      for (let i = 0; i < 40; i++) {
        const t = pinTarget({ ...config, seed: `s${i}`, level }, i);
        expect(t.value).toBeGreaterThanOrEqual(line.min);
        expect(t.value).toBeLessThanOrEqual(line.max);
        if (level !== 3) expect(Number.isInteger(t.value)).toBe(true);
        else expect(t.value).toBeGreaterThan(0);
        if (t.d && t.n) expect(t.n / t.d).toBe(t.value);
      }
    }
  });

  it("puts a negative target on the −10 to 10 line left of the middle", () => {
    const t = { value: -5 };
    expect(pinPosition({ ...config, level: 4 }, t)).toBe(250);
  });
});

describe("Pin It game", () => {
  it("ends after ten throws, adds up the stars and ignores later pins", () => {
    let s = initPinIt(config);
    for (let i = 0; i < PIN_THROWS; i++) {
      const t = nextPinIt(s);
      s = actPinIt(s, { kind: "pin", pin: pinPosition(s.config, t as { value: number }) });
    }
    expect(s.stars).toBe(30);
    expect(nextPinIt(s)).toBeNull();
    expect(actPinIt(s, { kind: "pin", pin: 500 })).toBe(s);
  });

  it("refuses a pin off the line without changing the state", () => {
    const s = initPinIt(config);
    expect(actPinIt(s, { kind: "pin", pin: -1 })).toBe(s);
    expect(actPinIt(s, { kind: "pin", pin: 1001 })).toBe(s);
    expect(actPinIt(s, { kind: "pin", pin: 10.5 })).toBe(s);
  });

  it("shows a kid the current target and the last result, never a later target", () => {
    let s = initPinIt(config);
    const first = nextPinIt(s);
    s = actPinIt(s, { kind: "pin", pin: 0 });
    const view = pinItView(s);
    expect(view.target).toEqual(pinTarget(config, 1));
    expect(view.last?.target).toEqual(first);
    expect(JSON.stringify(view)).not.toContain(JSON.stringify(pinTarget(config, 2)));
  });
});

describe("Pin It level", () => {
  it("spreads the share of levels reached over the five lines", () => {
    const ids = ["add.within10"];
    const top = (defaultCatalog.byId.get("add.within10")?.levels.length ?? 1) - 1;
    expect(pinLevel(defaultCatalog, ids, () => 0)).toBe(0);
    expect(pinLevel(defaultCatalog, ids, () => top)).toBe(PIN_LINES.length - 1);
    expect(pinLevel(defaultCatalog, [], () => 0)).toBe(0);
  });
});
