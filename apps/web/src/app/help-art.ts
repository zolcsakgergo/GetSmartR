import { esc } from "./dom.ts";

/**
 * Drawings for the help screen. Colours come from the kit through class names (help.css), so the drawings follow the
 * five layout colours. The <svg> elements carry no namespace attribute: the HTML parser supplies it, and the build's
 * address check rejects any address in the code.
 */
const svg = (viewBox: string, label: string, body: string): string =>
  `<svg class="hart" viewBox="${viewBox}" role="img" aria-label="${esc(label)}">${body}</svg>`;

const tick = (cx: number, cy: number): string =>
  `<path class="line" d="M${cx - 6} ${cy}l4 4 8-9"/>`;
const cross = (cx: number, cy: number): string =>
  `<path class="line" d="M${cx - 5} ${cy - 5}l10 10M${cx + 5} ${cy - 5}l-10 10"/>`;
const heart = (x: number, y: number, lost: boolean): string =>
  `<path transform="translate(${x} ${y}) scale(1.5)" class="${lost ? "paper dash" : "brand"}" d="M12 21C4 14 2 10 2 7a5 5 0 0 1 10-1 5 5 0 0 1 10 1c0 3-2 7-10 14z"/>`;
const arrow = (x1: number, y1: number, x2: number, y2: number): string =>
  `<path class="line" d="M${x1} ${y1}L${x2} ${y2}"/><path class="line" d="M${x2 - 7} ${y2 - 8}L${x2} ${y2}L${x2 + 7} ${y2 - 8}"/>`;

/** Eight question dots, the first five answered, and an arrow down to a level meter. */
export function warmupArt(label: string, total: number): string {
  const dots = Array.from({ length: total }, (_, i) => {
    const cx = 30 + i * (280 / Math.max(1, total - 1));
    return `<circle class="${i < 5 ? "yes" : "paper"}" cx="${cx}" cy="30" r="16"/><text x="${cx}" y="36" class="n">${i + 1}</text>`;
  }).join("");
  const bars = [16, 28, 40, 52]
    .map(
      (h, i) =>
        `<rect class="${i === 2 ? "brand" : "paper"}" x="${128 + i * 28}" y="${142 - h}" width="22" height="${h}" rx="4"/>`,
    )
    .join("");
  return svg("0 0 340 150", label, `${dots}${arrow(170, 56, 170, 80)}${bars}`);
}

/** A half-empty time bar and four answers: three right with their points, one wrong with its pause. */
export function sprintArt(
  label: string,
  clock: string,
  points: readonly number[],
  pause: string,
): string {
  const bubbles = [...points.map((p) => `+${p}`), pause]
    .map((text, i) => {
      const x = 10 + i * 82;
      const right = i < points.length;
      return `<rect class="paper${right ? "" : " dash"}" x="${x}" y="64" width="74" height="74" rx="14"/><circle class="${right ? "yes" : "paper dash"}" cx="${x + 37}" cy="88" r="14"/>${right ? tick(x + 37, 88) : cross(x + 37, 88)}<text x="${x + 37}" y="126" class="s">${esc(text)}</text>`;
    })
    .join("");
  const bar = `<rect class="brand" x="10" y="14" width="150" height="28" rx="14"/><rect class="frame" x="10" y="14" width="250" height="28" rx="14"/><text x="300" y="36">${esc(clock)}</text>`;
  return svg("0 0 340 150", label, `${bar}${bubbles}`);
}

/** A track of `target` steps, `done` of them filled, a runner on the last filled one and a flag at the end. */
export function raceArt(label: string, done: number, target: number): string {
  const w = 290 / target;
  const steps = Array.from({ length: target }, (_, i) => {
    const x = 8 + i * w;
    return `<rect class="${i < done ? "yes" : "paper"}" x="${x}" y="52" width="${w - 4}" height="${w - 4}" rx="5"/><text x="${x + (w - 4) / 2}" y="${52 + (w - 4) / 2 + 5}" class="n">${i + 1}</text>`;
  }).join("");
  const rx = 8 + (done - 1) * w + (w - 4) / 2;
  const runner = `<circle class="p4" cx="${rx}" cy="28" r="13"/><circle class="ink" cx="${rx - 4}" cy="26" r="2"/><circle class="ink" cx="${rx + 4}" cy="26" r="2"/><path class="line" d="M${rx - 4} 32q4 3 8 0"/>`;
  const flag = `<path class="line" d="M318 84V18"/><path class="sun" d="M318 18l18 8-18 8z"/>`;
  return svg(
    "0 0 340 110",
    label,
    `${steps}${runner}${flag}<text x="150" y="104" class="s">${done} / ${target}</text>`,
  );
}

/** Hearts, one of them lost, beside a staircase of levels that climbs after every `every` right answers. */
export function survivalArt(label: string, lives: number, every: number): string {
  const hearts = Array.from({ length: lives }, (_, i) =>
    heart(6 + i * 40, 56, i === lives - 1),
  ).join("");
  let stairs = "";
  for (let i = 0; i < 4; i++) {
    const x = 150 + i * 45;
    const top = 118 - i * 26;
    stairs += `<rect class="${i === 3 ? "sun" : "paper"}" x="${x}" y="${top}" width="45" height="${142 - top}" rx="3"/><text x="${x + 22.5}" y="${top + 21}" class="n">${i + 1}</text>`;
    if (i > 0) {
      for (let j = 0; j < every; j++)
        stairs += `<circle class="yes" cx="${x - 33 + j * 11}" cy="${top + 12}" r="4.5"/>`;
    }
  }
  return svg("0 0 340 150", label, `${hearts}${stairs}`);
}

const hostArt = (): string => {
  const code = ["K", "7", "P"]
    .map(
      (c, i) =>
        `<rect class="paper" x="${18 + i * 22}" y="26" width="18" height="24" rx="4"/><text x="${27 + i * 22}" y="44" class="s">${c}</text>`,
    )
    .join("");
  const qrBits = [0b11101, 0b10101, 0b11011, 0b00110, 0b11101];
  const qr = qrBits
    .flatMap((row, y) =>
      Array.from({ length: 5 }, (_, x) =>
        (row >> (4 - x)) & 1
          ? `<rect class="ink" x="${100 + x * 8}" y="${20 + y * 8}" width="8" height="8"/>`
          : "",
      ),
    )
    .join("");
  return `<rect class="paper" x="8" y="8" width="144" height="70" rx="8"/>${code}${qr}<path class="line" d="M80 78v12M58 92h44"/>`;
};

const phoneArt = (): string => {
  const keys = ["K", "7", "P", "2", "Q", "M"]
    .map(
      (c, i) =>
        `<rect class="paper" x="${58 + (i % 3) * 15}" y="${30 + Math.floor(i / 3) * 22}" width="13" height="18" rx="3"/><text x="${64.5 + (i % 3) * 15}" y="${44 + Math.floor(i / 3) * 22}" class="xs">${c}</text>`,
    )
    .join("");
  return `<rect class="paper" x="50" y="4" width="60" height="92" rx="10"/><path class="line" d="M72 14h16"/>${keys}<rect class="sun" x="60" y="78" width="40" height="10" rx="4"/>`;
};

const doorArt = (): string =>
  `<rect class="paper" x="16" y="8" width="56" height="88" rx="4"/><circle class="ink" cx="62" cy="54" r="3"/><circle class="p1" cx="102" cy="38" r="22"/><circle class="ink" cx="95" cy="34" r="2.5"/><circle class="ink" cx="109" cy="34" r="2.5"/><path class="line" d="M95 45q7 5 14 0"/><rect class="yes" x="80" y="70" width="48" height="24" rx="8"/>${tick(104, 81)}`;

const countdownArt = (): string => {
  const phones = [86, 110, 134]
    .map(
      (x, i) =>
        `<rect class="paper" x="${x}" y="30" width="20" height="38" rx="4"/><rect class="p${[2, 5, 7][i]}" x="${x + 5}" y="38" width="10" height="10" rx="5"/><path class="line thin" d="M${x + 5} 58h10"/>`,
    )
    .join("");
  return `<circle class="sun" cx="40" cy="50" r="30"/><text x="40" y="63" class="big">3</text>${phones}`;
};

const boardArt = (): string => {
  const rows = [70, 54, 40]
    .map(
      (len, i) =>
        `<circle class="sun" cx="38" cy="${32 + i * 22}" r="9"/><text x="38" y="${37 + i * 22}" class="xs">${i + 1}</text><rect class="p${[3, 6, 8][i]}" x="54" y="${25 + i * 22}" width="${len}" height="14" rx="7"/>`,
    )
    .join("");
  return `<rect class="paper" x="20" y="10" width="120" height="84" rx="10"/>${rows}<path class="sun" d="M132 6l4 9 10 1-8 6 3 10-9-6-9 6 3-10-8-6 10-1z"/>`;
};

/** The five steps of a Brain Arena, in order: host, join, knock, countdown, board. */
export function arenaArts(labels: readonly string[]): string[] {
  return [hostArt, phoneArt, doorArt, countdownArt, boardArt].map((draw, i) =>
    svg("0 0 160 100", labels[i] ?? "", draw()),
  );
}

const hexPath = (cx: number, cy: number, r: number): string =>
  `M${Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i + Math.PI / 6;
    return `${(cx + r * Math.cos(a)).toFixed(1)} ${(cy + r * Math.sin(a)).toFixed(1)}`;
  }).join("L")}z`;

/** Small pictures for the games that are not playable yet; their names sit beside them, so they are decoration. */
export const soonIcons: Record<string, string> = {
  fortune:
    '<ellipse class="sun" cx="32" cy="46" rx="20" ry="8"/><ellipse class="sun" cx="32" cy="36" rx="20" ry="8"/><ellipse class="sun" cx="32" cy="26" rx="20" ry="8"/>',
  archipelago:
    '<path class="brand" d="M4 44q7-6 14 0t14 0 14 0 14 0v14H4z"/><path class="yes" d="M14 44q18-30 36 0z"/><circle class="sun" cx="48" cy="14" r="7"/>',
  detectives:
    '<circle class="paper" cx="26" cy="26" r="16"/><path class="line wide" d="M38 38l18 18"/><text x="26" y="33" class="s">?</text>',
  conquest: `<path class="p1" d="${hexPath(20, 22, 13)}"/><path class="p3" d="${hexPath(43, 22, 13)}"/><path class="p5" d="${hexPath(31.5, 42, 13)}"/>`,
  tricks:
    '<rect class="paper" x="10" y="14" width="26" height="38" rx="4" transform="rotate(-14 23 33)"/><rect class="paper" x="20" y="10" width="26" height="38" rx="4"/><rect class="sun" x="30" y="14" width="26" height="38" rx="4" transform="rotate(14 43 33)"/>',
  teams:
    '<circle class="brand" cx="20" cy="24" r="12"/><circle class="sun" cx="44" cy="24" r="12"/><circle class="yes" cx="32" cy="44" r="12"/>',
};

export const soonIcon = (id: string): string =>
  `<svg class="hart icon" viewBox="0 0 64 64" aria-hidden="true">${soonIcons[id] ?? ""}</svg>`;
