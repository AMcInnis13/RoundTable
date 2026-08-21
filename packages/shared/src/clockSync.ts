/**
 * Estimating how far a device's clock sits from the server's.
 *
 * The turn timer is derived, not broadcast: each client computes the countdown
 * from `turnStartedAt + turnDurationMs` against its own clock (see
 * `turnTimer.ts`). That only produces the same number on every phone if every
 * phone agrees what time it is — and phones do not. A device a few seconds off
 * would show a visibly different countdown from the one next to it, which is
 * precisely the disagreement this app exists to prevent.
 *
 * The method is the standard round-trip estimate. The client notes when it
 * asked, the server reports its own clock, the client notes when the answer
 * arrived, and the midpoint of the client's two readings is treated as the
 * moment the server spoke.
 *
 * That midpoint assumes the request and the response each took half the round
 * trip. Real networks are not symmetric, so the estimate carries an error up to
 * about half the round-trip time — which is why {@link bestClockOffset} prefers
 * the fastest sample rather than averaging them all.
 */

export interface ClockSample {
  /** Client clock when the request went out. */
  readonly clientSentAt: number;
  /** Server clock when the request was answered. */
  readonly serverTime: number;
  /** Client clock when the answer arrived. */
  readonly clientReceivedAt: number;
}

/** How long the round trip took, by the client's own clock. */
export function roundTripMs(sample: ClockSample): number {
  return sample.clientReceivedAt - sample.clientSentAt;
}

/**
 * Milliseconds to add to a client clock to read as the server's.
 *
 * Positive means the client is running behind the server.
 */
export function computeClockOffset(sample: ClockSample): number {
  const clientMidpoint = (sample.clientSentAt + sample.clientReceivedAt) / 2;
  return sample.serverTime - clientMidpoint;
}

/**
 * The most trustworthy offset from several samples: the one from the fastest
 * round trip.
 *
 * Averaging would fold every delayed sample into the answer. A single fast
 * exchange has the least room for asymmetry between the two legs, so it gives
 * the tightest bound on the error — the same reason NTP favours low-latency
 * samples. Returns `undefined` for no samples, so callers must decide what an
 * unsynchronised clock means rather than silently getting a zero.
 */
export function bestClockOffset(samples: readonly ClockSample[]): number | undefined {
  let best: ClockSample | undefined;
  for (const sample of samples) {
    if (best === undefined || roundTripMs(sample) < roundTripMs(best)) {
      best = sample;
    }
  }
  return best === undefined ? undefined : computeClockOffset(best);
}

/**
 * A client clock reading, corrected to server time.
 *
 * This is what every timer calculation on a client should be fed — never a raw
 * `Date.now()`.
 */
export function correctedNow(clientNow: number, offset: number): number {
  return clientNow + offset;
}
