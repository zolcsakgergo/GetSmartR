import { word } from "./i18n.ts";

/** The hint for a step that leaves a number as it is, too small to split. */
const unchanged = (op: string, n: number) =>
  word(`${op} ${n} changes nothing`, `${op} ${n}: nem változik`);

/**
 * The owl's easier way through a card, worked out on the child's device. It never names the card's answer:
 * the steps only reach it once the child works them.
 */
export function owlSteps(card: string, kind?: "double" | "half"): string {
  const [x, op, y, , z] = card.split(" ") as [string, string, string, string?, string?];
  const a = Number(x),
    b = Number(y);
  // A missing number is found by turning the sum round.
  if (y === "?")
    return op === "+"
      ? `${z} − ${a}`
      : op === "−"
        ? `${a} − ${z}`
        : op === "×"
          ? `${z} ÷ ${a}`
          : `${a} ÷ ${z}`;
  // A half's card holds the answer as one of its numbers, so it is asked as the two equal parts.
  if (kind === "half") return `? + ? = ${a}`;
  if (op === "÷") return `${b} × ? = ${a}`;
  if (op === "×") {
    if (kind === "double") return `${b} + ${b}`;
    if (b > 5) return `${a} × 5 + ${a} × ${b - 5}`;
    if (b > 1) return `${a} × ${b - 1} + ${a}`;
    return b ? unchanged(op, b) : word("0 groups: nothing", "0 csoport: semmi");
  }
  // What the first step takes to reach a ten.
  const ten = op === "+" ? (10 - (a % 10)) % 10 : a % 10;
  const first = ten && b > ten ? ten : b > 10 ? 10 : b > 1 ? 1 : 0;
  if (first) return `${a} ${op} ${first} ${op} ${b - first}`;
  if (!b) return unchanged(op, b);
  return op === "+"
    ? word(`${a} → one step up`, `${a} → egy lépés fel`)
    : word(`${a} → one step down`, `${a} → egy lépés le`);
}
