// Source: the whole-app test's finding that a child's face did not match their animal name ("Bright Eagle" with a
// tiger's face), and the ask that names already given in a running arena stay.
import { describe, expect, it } from "vitest";
import { isGeneratedName, rollIdentity } from "../src/names.ts";

const FACES = {
  en: {
    Otter: "🦦",
    Panda: "🐼",
    Fox: "🦊",
    Owl: "🦉",
    Dolphin: "🐬",
    Penguin: "🐧",
    Koala: "🐨",
    Tiger: "🐯",
    Rabbit: "🐰",
    Turtle: "🐢",
    Eagle: "🦅",
    Wolf: "🐺",
    Hedgehog: "🦔",
    Whale: "🐳",
    Lion: "🦁",
    Frog: "🐸",
  },
  hu: {
    Vidra: "🦦",
    Panda: "🐼",
    Róka: "🦊",
    Bagoly: "🦉",
    Delfin: "🐬",
    Pingvin: "🐧",
    Koala: "🐨",
    Tigris: "🐯",
    Nyuszi: "🐰",
    Teknős: "🐢",
    Sas: "🦅",
    Farkas: "🐺",
    Sün: "🦔",
    Bálna: "🐳",
    Oroszlán: "🦁",
    Béka: "🐸",
  },
} as const;

describe("a rolled identity", () => {
  it.each(["en", "hu"] as const)("wears the face of the animal in its name (%s)", (locale) => {
    const faces: Record<string, string> = FACES[locale];
    const seen = new Set<string>();
    // 16 animals: 2000 rolls miss one with a chance below 1 in 10^54.
    for (let i = 0; i < 2000; i++) {
      const { nickname, avatar } = rollIdentity(locale);
      const animal = nickname.split(" ")[1] as string;
      expect(avatar, nickname).toBe(faces[animal]);
      seen.add(animal);
    }
    expect([...seen].sort()).toEqual(Object.keys(faces).sort());
  });

  it("still lets in a child who holds a name that is no longer rolled", () => {
    for (const name of ["Brave Falcon", "Calm Lynx 2", "Bátor Sólyom", "Vidám Hiúz"])
      expect(isGeneratedName(name), name).toBe(true);
  });
});
