import { expect, it } from "vitest";
import { ANIMALS, zooAnimal } from "../src/app/zoo-map.ts";
import { zooMap } from "../src/app/zooclass.ts";

// docs/rooms.md: fox, rabbit, panda and lion nicknames take precedence over the seat on both screens.
it.each([
  ["p4", "Swift Fox", "fox"],
  ["p4", "Gyors Róka", "fox"],
  ["p5", "Brave Rabbit", "rabbit"],
  ["p5", "Bátor Nyuszi", "rabbit"],
  ["p1", "Calm Panda", "panda"],
  ["p1", "Brave Lion", "lion"],
  ["p2", "Bátor Oroszlán", "lion"],
  ["p2", "Swift Otter", "rabbit"],
  ["p4", "Gyors Vidra", "elephant"],
  ["p5", "Brave Owl", "lion"],
  ["p6", "Bátor Bagoly", "fox"],
])("seat %s called %s is a %s on the child's and the teacher's screens", (id, nickname, animal) => {
  const racer = { id, nickname, score: 0 };
  expect.soft(ANIMALS[zooAnimal(racer)], "child's racer").toBe(animal);
  expect(zooMap([racer], 24, ""), "teacher's map marker").toContain(
    `<i class="${animal}" data-id="${id}"`,
  );
});
