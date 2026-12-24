import { esc } from "./dom.ts";

/**
 * Drawings shared by the picker and guide. Colours come from the kit through drawings.css, so they follow the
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

/** Three stacks of tokens, taller for the bigger risks, each with what it wins and loses. */
export function fortuneArt(label: string, stakes: readonly (readonly [number, number])[]): string {
  const body = stakes
    .map(([win, loss], i) => {
      const x = 60 + i * 110;
      const coins = Array.from(
        { length: 2 + i * 2 },
        (_, j) => `<ellipse class="sun" cx="${x}" cy="${96 - j * 10}" rx="28" ry="9"/>`,
      ).join("");
      return `${coins}<text x="${x}" y="126" class="n">+${win}</text><text x="${x}" y="146" class="n">−${loss}</text>`;
    })
    .join("");
  return svg("0 0 340 150", label, body);
}

/** A dotted sea route of squares, some of them challenge squares, a boat on it and a die. */
export function archipelagoArt(label: string): string {
  const squares = Array.from({ length: 9 }, (_, i) => {
    const x = 20 + i * 30;
    const y = 96 + Math.round(Math.sin(i / 1.4) * 14);
    return `<rect class="${i === 2 || i === 7 ? "sun" : "paper"}" x="${x}" y="${y}" width="24" height="24" rx="5"/>`;
  }).join("");
  const islands =
    '<path class="yes" d="M6 70q20-40 44 0z"/><path class="yes" d="M286 72q24-48 50 0z"/><path class="line thin dash" d="M6 136q160 18 330 0"/>';
  const boat =
    '<path class="brand" d="M126 84h30l-6 10h-18z"/><path class="line thin" d="M141 84V62"/><path class="paper" d="M143 64l14 16h-14z"/>';
  const die =
    '<rect class="paper" x="196" y="14" width="44" height="44" rx="8"/><circle class="ink" cx="208" cy="26" r="4"/><circle class="ink" cx="228" cy="26" r="4"/><circle class="ink" cx="208" cy="46" r="4"/><circle class="ink" cx="228" cy="46" r="4"/>';
  return svg("0 0 340 150", label, `${islands}${squares}${boat}${die}`);
}

/** Six sums, each giving one digit of the code, and a magnifying glass. */
export function detectivesArt(label: string, digits: readonly number[]): string {
  const boxes = digits
    .map(
      (d, i) =>
        `<rect class="${i < 4 ? "yes" : "paper"}" x="${14 + i * 42}" y="78" width="36" height="48" rx="8"/><text x="${32 + i * 42}" y="110">${d}</text>`,
    )
    .join("");
  const sums = digits
    .map(
      (_, i) =>
        `<rect class="paper" x="${20 + i * 42}" y="24" width="24" height="16" rx="4"/><path class="line thin" d="M${32 + i * 42} 44v26"/>`,
    )
    .join("");
  const glass =
    '<circle class="paper" cx="292" cy="58" r="26"/><path class="line wide" d="M310 78l20 22"/><text x="292" y="66">?</text>';
  return svg("0 0 340 150", label, `${sums}${boxes}${glass}`);
}

/** A small map of hexagon tiles in two players' colours, one gold tile and a castle on one of them. */
export function conquestArt(label: string): string {
  const owners = [
    "p1",
    "p1",
    "paper",
    "p3",
    "p1",
    "sun",
    "paper",
    "p3",
    "paper",
    "p1",
    "paper",
    "p3",
  ];
  const at = (i: number) => {
    const row = Math.floor(i / 4);
    return { cx: 91 + (i % 4) * 45 + (row % 2) * 22.5, cy: 30 + row * 39 };
  };
  const tiles = owners
    .map((cls, i) => `<path class="${cls}" d="${hexPath(at(i).cx, at(i).cy, 26)}"/>`)
    .join("");
  const { cx, cy } = at(3);
  const castle = `<path class="paper" d="M${cx - 12} ${cy + 12}v-20h6v5h4v-5h4v5h4v-5h6v20z"/>`;
  return svg("0 0 340 150", label, `${tiles}${castle}`);
}

/** Three played cards; the biggest right answer wins the trick and gets a crown. */
export function tricksArt(label: string, answers: readonly number[]): string {
  const best = Math.max(...answers);
  const cards = answers
    .map(
      (a, i) =>
        `<rect class="${a === best ? "sun" : "paper"}" x="${40 + i * 96}" y="40" width="70" height="98" rx="10"/><text x="${75 + i * 96}" y="98">${a}</text>`,
    )
    .join("");
  const x = 75 + answers.indexOf(best) * 96;
  const crown = `<path class="sun" d="M${x - 20} 30l4-22 9 12 7-16 7 16 9-12 4 22z"/>`;
  return svg("0 0 340 150", label, `${cards}${crown}`);
}

/** A bingo card with some answers marked and the second row full. */
export function bingoArt(label: string, numbers: readonly number[]): string {
  const marked = new Set([1, 4, 5, 6, 7, 10, 15]);
  const cells = numbers
    .map((n, i) => {
      const x = 90 + (i % 4) * 40;
      const y = 4 + Math.floor(i / 4) * 36;
      return `<rect class="${marked.has(i) ? "yes" : "paper"}" x="${x}" y="${y}" width="36" height="32" rx="6"/><text x="${x + 18}" y="${y + 22}" class="n">${n}</text>`;
    })
    .join("");
  return svg(
    "0 0 340 150",
    label,
    `${cells}<rect class="frame" x="84" y="35" width="172" height="42" rx="10"/>`,
  );
}

/** A number line from 0 to `max` with a coral pin, as the game draws it, a little short of the number, and the stars it earned. */
export function pinitArt(
  label: string,
  max: number,
  pin: number,
  target: number,
  stars: number,
): string {
  const at = (v: number) => 30 + (v / max) * 280;
  const ticks = Array.from({ length: 11 }, (_, i) => {
    const x = 30 + i * 28;
    return `<path class="line thin" d="M${x} 92v${i % 5 === 0 ? 16 : 8}"/>`;
  }).join("");
  const ends = `<text x="30" y="132" class="n">0</text><text x="310" y="132" class="n">${max}</text>`;
  const pinMark = `<path class="p1" d="M${at(pin)} 92l-10-22a11 11 0 1 1 20 0z"/>`;
  const truth = `<circle class="sun" cx="${at(target)}" cy="114" r="6"/><text x="${at(target)}" y="140" class="n">${target}</text>`;
  const starRow = Array.from(
    { length: 3 },
    (_, i) =>
      `<path class="${i < stars ? "sun" : "paper"}" transform="translate(${36 + i * 30} 14)" d="M12 0l3.5 8 8.5.8-6.4 5.6 1.9 8.4L12 18.5 4.5 22.8l1.9-8.4L0 8.8 8.5 8z"/>`,
  ).join("");
  return svg(
    "0 0 340 150",
    label,
    `<path class="line" d="M30 100h280"/>${ticks}${ends}${truth}${pinMark}${starRow}`,
  );
}

/** A scale tipped toward the sum whose number is too big. */
export function balanceArt(label: string, left: string, right: string): string {
  const pan = (x: number, y: number, text: string) =>
    `<path class="line thin" d="M${x} ${y}l-34 34M${x} ${y}l34 34"/><path class="paper" d="M${x - 44} ${y + 34}h88q-6 22-44 22t-44-22z"/><text x="${x}" y="${y + 51}" class="n">${esc(text)}</text>`;
  return svg(
    "0 0 340 150",
    label,
    `<path class="line" d="M170 36v104M130 140h80"/><path class="line wide" d="M80 52L260 20"/>${pan(80, 52, left)}${pan(260, 20, right)}<circle class="sun" cx="170" cy="36" r="7"/>`,
  );
}

/** A three-row tower: each brick is the sum of the two below it, and one brick is still empty. */
export function pyramidArt(label: string, rows: readonly (readonly (number | null)[])[]): string {
  const w = 64;
  const bricks = rows
    .flatMap((row, r) =>
      row.map((n, c) => {
        const x = 170 - (row.length * w) / 2 + c * w;
        const y = 8 + r * 46;
        return `<rect class="${n === null ? "sun dash" : "paper"}" x="${x + 2}" y="${y}" width="${w - 4}" height="40" rx="6"/><text x="${x + w / 2}" y="${y + 28}">${n ?? "?"}</text>`;
      }),
    )
    .join("");
  return svg("0 0 340 150", label, bricks);
}

/** A rope with a post at each end and ticks for each notch; the knot sits the given notches toward the right-hand team. */
export function tugArt(label: string, notches: number, knot: number): string {
  const step = 12;
  const mid = 170;
  const ticks = Array.from({ length: 2 * notches + 1 }, (_, i) => {
    const x = mid + (i - notches) * step;
    return `<path class="line" d="M${x} 62v${i === notches ? 22 : 12}"/>`;
  }).join("");
  const body = `<path class="line wide" d="M40 78h260"/>${ticks}<circle class="p1" cx="26" cy="78" r="14"/><circle class="p5" cx="314" cy="78" r="14"/><rect class="sun" x="${mid + knot * step - 6}" y="66" width="12" height="24" rx="4"/>`;
  return svg("0 0 340 150", label, body);
}

/** One frame of a strip of `frames` square pictures of the sea games. */
const cut = (name: string, x: number, y: number, size: number, frames = 6, turn = "") =>
  `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 1 1"><image href="/sea/${name}.webp" width="${frames}" height="1" preserveAspectRatio="none"${turn}/></svg>`;
const still = (name: string, x: number, y: number, size: number) =>
  `<image href="/sea/${name}.webp" x="${x}" y="${y}" width="${size}" height="${size}"/>`;
/** The sea games' water, with sand from `sand` down. */
const sea = (label: string, sand: number, body: string) =>
  svg(
    "0 0 340 150",
    label,
    `<rect class="water" width="340" height="150" rx="16"/><rect class="sand" y="${sand}" width="340" height="${150 - sand}"/>${body}`,
  );

/** A turtle going for a little fish with a sum on it, a shark behind, on the sea games' water. */
export function gulpArt(label: string): string {
  const sum = (x: number, y: number, words: string) =>
    `<rect x="${x}" y="${y}" width="54" height="22" rx="11"/><text x="${x + 27}" y="${y + 16}">${words}</text>`;
  return sea(
    label,
    124,
    `${cut("shark", 2, 36, 108)}${cut("turtle", 112, 46, 96)}${cut("fish-pink", 232, 30, 66)}<g class="fishsum">${sum(238, 92, "4 + 2")}${sum(140, 8, "6")}</g>`,
  );
}

/** A sleeping shark over a heap of pearls, with a fish carrying one away, on the sea games' water. */
export function napArt(label: string): string {
  const pearls = [0, 1, 2, 3, 4].map((i) => still("pearl", 132 + i * 14, 112 + (i % 2) * 6, 20));
  return sea(
    label,
    118,
    `${cut("shark-nap", 162, 8, 150, 7, ' transform="matrix(-1 0 0 1 1 0)"')}${pearls.join("")}${cut("fish-orange", 46, 52, 66)}${still("pearl", 72, 34, 22)}`,
  );
}

/** A bed of corals on the sea games' water, two anemones side by side and a clownfish living in a third. */
export function reefArt(label: string): string {
  const coral = (kind: number, x: number, y: number) => still(`coral-${kind}`, x, y, 58);
  return sea(
    label,
    76,
    `${coral(3, 40, 46)}${coral(1, 118, 44)}${coral(0, 54, 86)}${coral(0, 116, 86)}${coral(2, 184, 84)}${coral(0, 228, 66)}${cut("fish-orange", 220, 28, 68)}<ellipse cx="208" cy="80" rx="24" ry="9" class="spot"/>`,
  );
}

/** An octopus under three beach balls, each with a sum, on the sea games' water. */
export function juggleArt(label: string): string {
  // The size is set in style: .hart text sets its own, which an attribute would not override.
  const ball = (x: number, y: number, fill: string, sum: string) =>
    `<circle cx="${x}" cy="${y}" r="27" fill="${fill}" stroke="#17153b" stroke-width="2.5"/><rect x="${x - 24}" y="${y - 10}" width="48" height="20" rx="10" fill="#f5f6ff" stroke="#17153b" stroke-width="2"/><text x="${x}" y="${y + 4.5}" style="font-size:13px">${sum}</text>`;
  // The first of the picture's three faces.
  const octopus = `<svg x="114" y="46" width="112" height="112" viewBox="0 0 1 1"><image href="/sea/octopus.webp" width="3" height="1" preserveAspectRatio="none"/></svg>`;
  const body = `<rect width="340" height="150" rx="16" fill="#3cbcf5"/><path d="M0 124H340V134Q340 150 324 150H16Q0 150 0 134Z" fill="#f5e4ad"/>${octopus}${ball(70, 74, "#ff7a5c", "3 + 4")}${ball(170, 31, "#ffc933", "9 − 2")}${ball(272, 58, "#2fd9a3", "6 + 5")}`;
  return svg("0 0 340 150", label, body);
}

/** The zoo gate, a winding trail of `total` sections with the first `done` earned and an animal on the last of them, and the waterfall. */
export function zooArt(label: string, done: number, total: number): string {
  const at = (i: number) => ({ x: 46 + i * 24, y: 96 - Math.round(Math.sin(i / 2) * 12) });
  const trail = Array.from({ length: total }, (_, i) => {
    const { x, y } = at(i);
    return `<rect class="${i < done ? "yes" : "paper"}" x="${x}" y="${y}" width="20" height="14" rx="4"/>`;
  }).join("");
  const { x, y } = at(done - 1);
  const animal = `<circle class="p1" cx="${x + 10}" cy="${y - 14}" r="12"/><circle class="ink" cx="${x + 6}" cy="${y - 16}" r="2"/><circle class="ink" cx="${x + 14}" cy="${y - 16}" r="2"/>`;
  const gate = '<path class="line wide" d="M10 128V40M34 128V40M4 40h36"/>';
  const fall =
    '<rect class="paper" x="290" y="18" width="44" height="24" rx="8"/><rect class="p4" x="300" y="42" width="24" height="86"/>';
  return svg("0 0 340 150", label, `${gate}${trail}${animal}${fall}`);
}

/** A strip of factors with two clips, and a grid where one player has three squares in a row and the clips' product would make four. */
export function product4Art(label: string, clips: readonly [number, number]): string {
  const strip = Array.from({ length: 9 }, (_, i) => {
    const x = 56 + i * 26;
    const on = clips.includes(i + 1);
    return `<rect class="${on ? "sun" : "paper"}" x="${x}" y="4" width="22" height="24" rx="5"/><text x="${x + 11}" y="22" class="n">${i + 1}</text>`;
  }).join("");
  const owner: Record<number, string> = {
    7: "p1",
    8: "p1",
    9: "p1",
    14: "p3",
    15: "p3",
    21: "p3",
    27: "p1",
    32: "p3",
  };
  const cells = Array.from({ length: 36 }, (_, i) => {
    const x = 116 + (i % 6) * 18;
    const y = 38 + Math.floor(i / 6) * 18;
    return i === 10
      ? `<rect class="sun dash" x="${x}" y="${y}" width="16" height="16" rx="3"/><text x="${x + 8}" y="${y + 12}" class="xs">${clips[0] * clips[1]}</text>`
      : `<rect class="${owner[i] ?? "paper"}" x="${x}" y="${y}" width="16" height="16" rx="3"/>`;
  }).join("");
  return svg("0 0 340 150", label, `${strip}${cells}`);
}

/** Tiles joined by signs into a sum that lands on the target. */
export function targetArt(
  label: string,
  tiles: readonly number[],
  signs: string,
  target: number,
): string {
  const w = 340 / tiles.length;
  const body = tiles
    .map((t, i) => {
      const x = i * w + w / 2;
      return `<rect class="paper" x="${x - 22}" y="18" width="44" height="44" rx="8"/><text x="${x}" y="48" class="n">${t}</text>${i ? `<text x="${x - w / 2}" y="46" class="n">${esc(signs[i - 1] ?? "")}</text>` : ""}`;
    })
    .join("");
  return svg(
    "0 0 340 150",
    label,
    `${body}<rect class="sun" x="110" y="92" width="120" height="44" rx="10"/><text x="170" y="123" class="n">= ${target}</text>`,
  );
}
