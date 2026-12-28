import { expect, it } from "vitest";
import { ANIMALS, zooAnimal } from "../src/app/zoo-map.ts";
import { zooMap } from "../src/app/zooclass.ts";

// docs/rooms.md: a nickname that names a fox, rabbit or panda gets that animal and the rest take the five by seat. The
// child's race and the teacher's screen each hold a copy of that rule, so a child could be two animals at once.
it.each([
  ["p4", "Swift Fox", "fox"],
  ["p4", "Gyors Róka", "fox"],
  ["p5", "Brave Rabbit", "rabbit"],
  ["p5", "Bátor Nyuszi", "rabbit"],
  ["p1", "Calm Panda", "panda"],
  ["p2", "Swift Otter", "rabbit"],
  ["p4", "Gyors Vidra", "elephant"],
  ["p5", "Brave Owl", "lion"],
  ["p6", "Bátor Bagoly", "fox"],
])("seat %s called %s is a %s on the child's and the teacher's screens", (id, nickname, animal) => {
  const racer = { id, nickname, score: 0 };
  expect(ANIMALS[zooAnimal(racer)]).toBe(animal);
  expect(zooMap([racer], 24, "")).toContain(`<i class="${animal}" data-id="${id}"`);
});
