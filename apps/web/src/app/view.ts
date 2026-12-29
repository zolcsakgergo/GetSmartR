import type { AnswerSpec, AnswerValue, Locale } from "@getsmartr/core";
import { parseAnswer } from "@getsmartr/core";
import { ui } from "./i18n.ts";

/** m:ss for a clock that counts down to zero and never shows a negative time. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export interface RankedRow {
  id: string;
  rank: number;
}

export interface BoardView<T extends RankedRow> {
  /** The best rows, at most `limit`; a tie that straddles the limit keeps everyone tied at the last rank listed. */
  top: T[];
  /** How many ranked players are not in `top`. */
  rest: number;
  /** The viewer's own row and whether it is already in `top`. */
  own: { row: T; shown: boolean } | null;
  /** Rows sharing their rank with another row. */
  tiedIds: Set<string>;
}

/** Top eight plus the remainder for a shared screen; a kid's own row is always reachable. */
export function boardView<T extends RankedRow>(
  rows: readonly T[],
  ownId: string | null,
  limit = 8,
): BoardView<T> {
  const top = rows.slice(0, limit);
  const counts = new Map<number, number>();
  for (const r of rows) counts.set(r.rank, (counts.get(r.rank) ?? 0) + 1);
  const tiedIds = new Set(rows.filter((r) => (counts.get(r.rank) ?? 0) > 1).map((r) => r.id));
  const ownRow = ownId === null ? undefined : rows.find((r) => r.id === ownId);
  return {
    top,
    rest: Math.max(0, rows.length - top.length),
    own: ownRow ? { row: ownRow, shown: top.some((r) => r.id === ownRow.id) } : null,
    tiedIds,
  };
}

/** The sticker colour of a seat: p1 to p40 cycle through the eight player fills, the same on every screen. */
export function seatFill(id: string): number {
  const n = Number(/^p(\d+)$/.exec(id)?.[1] ?? 1);
  return (Math.max(1, n) - 1) % 8;
}

export type InputKind = "choice" | "keypad";

/** Which input a question gets: tiles when the engine offers options, otherwise the localised keypad. */
export function inputFor(answer: AnswerSpec): InputKind {
  return answer.kind === "choice" || answer.kind === "truefalse" ? "choice" : "keypad";
}

/**
 * The keys for an answer kind. The decimal key follows the language: a comma in Hungarian, a point in English. Where
 * answers can be negative they are whole, so the minus takes that key's place and the pad grows no row.
 */
export function keypadKeys(kind: AnswerSpec["kind"], locale: Locale, signed = false): string[] {
  const keys = ["7", "8", "9", "4", "5", "6", "1", "2", "3"];
  const last =
    kind === "fraction"
      ? "/"
      : kind === "ordering"
        ? " "
        : signed
          ? "−"
          : locale === "hu"
            ? ","
            : ".";
  return [...keys, last, "0"];
}

export type KeyPress = { key: string } | { op: "delete" | "clear" };

/** Applies one key to the typed text. Only characters the answer kind can use are accepted. */
export function pressKey(
  text: string,
  press: KeyPress,
  kind: AnswerSpec["kind"],
  signed = false,
): string {
  if ("op" in press) return press.op === "clear" ? "" : text.slice(0, -1);
  // The sign goes on or off in front whatever is typed, so digits typed first need no deleting.
  if (signed && /[-−]/.test(press.key)) return text[0] === "−" ? text.slice(1) : `−${text}`;
  const allowed = kind === "fraction" ? /^[0-9/]$/ : kind === "ordering" ? /^[0-9 ]$/ : /^[0-9.,]$/;
  if (!allowed.test(press.key) || text.length >= 12) return text;
  if ((press.key === "." || press.key === ",") && /[.,]/.test(text)) return text;
  if (press.key === "/" && text.includes("/")) return text;
  return text + press.key;
}

/** What to send for the typed text, or null while it cannot be read as an answer yet. */
export function typedAnswer(
  text: string,
  kind: AnswerSpec["kind"],
  locale: Locale,
): AnswerValue | null {
  return parseAnswer(text, kind, locale);
}

/** A comparison sign's name, for its button's label. */
export const optionLabel = (o: string): string =>
  o === "<" ? ui("cmp.lt") : o === "=" ? ui("cmp.eq") : o === ">" ? ui("cmp.gt") : o;
