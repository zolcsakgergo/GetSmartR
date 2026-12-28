/**
 * The class screen builds its own copy of the trail: the query makes it a second module to the bundler. Shared with
 * the race, the trail moves into a chunk of its own, and that chunk's overhead puts the race over its size limit.
 */
declare module "*zoo-trail.ts?class" {
  export const BOARD_W: typeof import("./zoo-trail.ts").BOARD_W;
  export const BOARD_H: typeof import("./zoo-trail.ts").BOARD_H;
  export const trail: typeof import("./zoo-trail.ts").trail;
  export const along: typeof import("./zoo-trail.ts").along;
}
