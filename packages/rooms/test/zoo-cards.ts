/** The number that answers a card: a sum, or the gap in "a + ? = c". */
export function solve(card: string): number {
  const [a, op, b, , total] = card.split(" ");
  const x = Number(a);
  const c = Number(total);
  if (b === "?") return { "+": c - x, "−": x - c, "×": c / x, "÷": x / c }[op as "+"];
  const y = Number(b);
  return { "+": x + y, "−": x - y, "×": x * y, "÷": x / y }[op as "+"];
}
