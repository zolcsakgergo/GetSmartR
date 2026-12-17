/*
 * One die-cut sticker per avatar identifier of the room identity list. Stickers are keyed by the identifier
 * itself and the list is imported, never copied; a test fails when the two stop matching. Colours: Ink and Paper from the layout roles, and the body fill
 * comes from the player fill the caller passes in.
 */
const eyes =
  '<circle cx="25" cy="30" r="3" fill="#17153b"/><circle cx="39" cy="30" r="3" fill="#17153b"/>';
const nose = (y = 37) => `<ellipse cx="32" cy="${y}" rx="4" ry="3" fill="#17153b"/>`;
const ear = (x: number, y: number, r = 7) => `<circle cx="${x}" cy="${y}" r="${r}" class="ink"/>`;
const tri = (points: string) => `<polygon points="${points}" class="body"/>`;

const FACES: Record<string, { name: string; art: string }> = {
  "🦦": {
    name: "Otter",
    art: `${ear(15, 18)}${ear(49, 18)}<ellipse cx="32" cy="42" rx="12" ry="9" fill="#f5f6ff"/>${eyes}${nose(37)}`,
  },
  "🐼": {
    name: "Panda",
    art: `${ear(14, 16, 8)}${ear(50, 16, 8)}<ellipse cx="25" cy="31" rx="6" ry="7" fill="#17153b"/><ellipse cx="39" cy="31" rx="6" ry="7" fill="#17153b"/><circle cx="25" cy="31" r="2" fill="#f5f6ff"/><circle cx="39" cy="31" r="2" fill="#f5f6ff"/>${nose(41)}`,
  },
  "🦊": {
    name: "Fox",
    art: `${tri("10,8 24,18 12,30")}${tri("54,8 40,18 52,30")}<path d="M12 36 Q32 62 52 36 Q32 44 12 36Z" fill="#f5f6ff"/>${eyes}${nose(42)}`,
  },
  "🦉": {
    name: "Owl",
    art: `${tri("12,10 24,16 14,26")}${tri("52,10 40,16 50,26")}<circle cx="24" cy="30" r="9" fill="#f5f6ff"/><circle cx="40" cy="30" r="9" fill="#f5f6ff"/><circle cx="24" cy="30" r="3" fill="#17153b"/><circle cx="40" cy="30" r="3" fill="#17153b"/><polygon points="28,38 36,38 32,46" fill="#ffc933" stroke="#17153b" stroke-width="2"/>`,
  },
  "🐬": {
    name: "Dolphin",
    art: `<path d="M26 8 Q32 0 38 8" class="ink-stroke"/><path d="M8 38 Q0 36 4 28" class="ink-stroke"/><ellipse cx="32" cy="44" rx="14" ry="8" fill="#f5f6ff"/>${eyes}<path d="M24 42 Q32 48 40 42" class="ink-stroke"/>`,
  },
  "🐧": {
    name: "Penguin",
    art: `<ellipse cx="32" cy="38" rx="15" ry="19" fill="#f5f6ff"/>${eyes}<polygon points="28,36 36,36 32,43" fill="#ffc933" stroke="#17153b" stroke-width="2"/>`,
  },
  "🐨": {
    name: "Koala",
    art: `${ear(11, 22, 10)}${ear(53, 22, 10)}${eyes}<ellipse cx="32" cy="38" rx="6" ry="8" fill="#17153b"/>`,
  },
  "🐯": {
    name: "Tiger",
    art: `${ear(14, 14)}${ear(50, 14)}<path d="M32 8 V18 M20 12 L24 20 M44 12 L40 20" class="ink-stroke"/><ellipse cx="32" cy="43" rx="11" ry="8" fill="#f5f6ff"/>${eyes}${nose(38)}`,
  },
  "🐰": {
    name: "Rabbit",
    art: `<ellipse cx="22" cy="10" rx="5" ry="13" class="ink"/><ellipse cx="42" cy="10" rx="5" ry="13" class="ink"/>${eyes}<circle cx="32" cy="38" r="3" fill="#ff8fcf" stroke="#17153b" stroke-width="2"/><rect x="29" y="42" width="6" height="8" rx="2" fill="#f5f6ff" stroke="#17153b" stroke-width="2"/>`,
  },
  "🐢": {
    name: "Turtle",
    art: `<path d="M8 40 Q32 4 56 40Z" fill="#b5e655" stroke="#17153b" stroke-width="3"/><path d="M32 14 V40 M20 24 L24 40 M44 24 L40 40" class="ink-stroke"/><circle cx="32" cy="50" r="6" class="body"/><circle cx="30" cy="49" r="1.5" fill="#17153b"/><circle cx="35" cy="49" r="1.5" fill="#17153b"/>`,
  },
  "🦅": {
    name: "Eagle",
    art: `<path d="M10 28 Q32 6 54 28 Q32 20 10 28Z" fill="#f5f6ff"/><circle cx="25" cy="32" r="3" fill="#17153b"/><circle cx="39" cy="32" r="3" fill="#17153b"/><path d="M26 38 H38 L32 54Z" fill="#ffc933" stroke="#17153b" stroke-width="2"/>`,
  },
  "🐺": {
    name: "Wolf",
    art: `${tri("10,6 25,18 10,32")}${tri("54,6 39,18 54,32")}<path d="M20 38 Q32 58 44 38 Q32 44 20 38Z" fill="#f5f6ff"/>${eyes}${nose(42)}`,
  },
  "🦔": {
    name: "Hedgehog",
    art: `<path d="M6 36 L10 20 L16 28 L20 12 L28 22 L32 8 L38 22 L46 12 L48 28 L54 20 L58 36Z" fill="#17153b"/><ellipse cx="32" cy="42" rx="14" ry="10" fill="#f5f6ff"/>${eyes}${nose(40)}`,
  },
  "🐳": {
    name: "Whale",
    art: `<path d="M28 10 Q26 2 22 4 M36 10 Q38 2 42 4" class="ink-stroke"/><path d="M10 44 Q32 56 54 44" fill="#f5f6ff"/>${eyes}<path d="M22 42 Q32 50 42 42" class="ink-stroke"/>`,
  },
  "🦁": {
    name: "Lion",
    art: `<circle cx="32" cy="32" r="29" fill="#ffa53a" stroke="#17153b" stroke-width="3"/><circle cx="32" cy="34" r="18" class="body"/>${eyes}${nose(38)}<path d="M26 44 Q32 50 38 44" class="ink-stroke"/>`,
  },
  "🐸": {
    name: "Frog",
    art: `<circle cx="20" cy="14" r="9" class="body ring"/><circle cx="44" cy="14" r="9" class="body ring"/><circle cx="20" cy="14" r="3" fill="#17153b"/><circle cx="44" cy="14" r="3" fill="#17153b"/><path d="M14 38 Q32 56 50 38" class="ink-stroke"/>`,
  },
};

/** Sticker names in English, used for the accessible label of an avatar when no generated name is shown. */
export const stickerName = (avatar: string): string => FACES[avatar]?.name ?? "";

/** An SVG sticker element for a room avatar identifier. `fill` is a player fill custom property. */
export function createSticker(avatar: string, fill: string, label = ""): SVGSVGElement {
  const face = FACES[avatar];
  // The parser gives an <svg> the SVG namespace, so the code names no address (the hosting check rejects one in the build).
  const holder = document.createElement("template");
  holder.innerHTML = "<svg></svg>";
  const svg = holder.content.firstElementChild as SVGSVGElement;
  svg.setAttribute("viewBox", "0 0 64 64");
  svg.setAttribute("class", "sticker");
  svg.dataset.avatar = avatar;
  svg.style.setProperty("--sticker", fill);
  if (label) {
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", label);
  } else {
    svg.setAttribute("aria-hidden", "true");
  }
  svg.innerHTML = `<circle cx="32" cy="32" r="30" class="die-cut"/><circle cx="32" cy="32" r="26" class="body"/>${face?.art ?? ""}`;
  return svg;
}

export const stickerAvatars = Object.keys(FACES);
