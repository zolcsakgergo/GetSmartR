export interface PingSample {
  /** Kid's clock when the ping left. */
  sentAt: number;
  /** Kid's clock when the pong arrived. */
  receivedAt: number;
  /** Host's clock when the ping reached it. */
  hostNow: number;
  /** How long the host held the ping before the pong left, so its own queue counts as neither leg of the trip. */
  heldMs?: number | undefined;
}

export const PING_SAMPLES = 5;
/** A kid keeps measuring, one ping at a time, for as long as they are in the room. */
export const PING_EVERY_MS = 5000;
/** Ordinary wifi jitter, so a very fast first trip does not rule out every other. */
const QUICK_MARGIN_MS = 30;

export interface ClockEstimate {
  /** Add to a kid-clock time to get host-clock time. */
  offsetMs: number;
  rttMs: number;
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)] as number;
};

/**
 * The offset is the median over the quick round trips only: a slow one may be slow one way, which skews it by half
 * the difference, so one good ping outweighs any number taken over a bad connection.
 */
export function estimateClock(samples: readonly PingSample[]): ClockEstimate | null {
  if (samples.length === 0) return null;
  const trips = samples.map(({ sentAt, receivedAt, hostNow, heldMs = 0 }) => ({
    rtt: receivedAt - sentAt - heldMs,
    offset: hostNow + (heldMs - sentAt - receivedAt) / 2,
  }));
  const quick = 2 * Math.min(...trips.map((t) => t.rtt)) + QUICK_MARGIN_MS;
  return {
    offsetMs: median(trips.filter((t) => t.rtt <= quick).map((t) => t.offset)),
    rttMs: median(trips.map((t) => t.rtt)),
  };
}
