export interface PingSample {
  /** Kid's clock when the ping left. */
  sentAt: number;
  /** Kid's clock when the pong arrived. */
  receivedAt: number;
  /** Host's clock stamped on the pong. */
  hostNow: number;
}

export const PING_SAMPLES = 5;

export interface ClockEstimate {
  /** Add to a kid-clock time to get host-clock time. */
  offsetMs: number;
  rttMs: number;
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)] as number;
};

/** Median of the samples, so one slow round trip does not skew the countdown. */
export function estimateClock(samples: readonly PingSample[]): ClockEstimate | null {
  if (samples.length === 0) return null;
  return {
    offsetMs: median(samples.map((s) => s.hostNow - (s.sentAt + s.receivedAt) / 2)),
    rttMs: median(samples.map((s) => s.receivedAt - s.sentAt)),
  };
}
