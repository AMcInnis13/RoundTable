import { describe, expect, it } from "vitest";

import { bestClockOffset, computeClockOffset, correctedNow, roundTripMs } from "./clockSync";
import type { ClockSample } from "./clockSync";
import { turnRemainingMs } from "./turnTimer";
import type { RoomState } from "./types";

describe("roundTripMs", () => {
  it("measures the gap between asking and hearing back", () => {
    expect(roundTripMs({ clientSentAt: 1000, serverTime: 0, clientReceivedAt: 1080 })).toBe(80);
  });

  it("is zero for an instantaneous exchange", () => {
    expect(roundTripMs({ clientSentAt: 1000, serverTime: 0, clientReceivedAt: 1000 })).toBe(0);
  });
});

describe("computeClockOffset", () => {
  it("is zero when the clocks already agree", () => {
    // Sent at 1000, answered at 1050, back at 1100: the midpoint is 1050, and
    // the server said 1050.
    expect(
      computeClockOffset({ clientSentAt: 1000, serverTime: 1050, clientReceivedAt: 1100 }),
    ).toBe(0);
  });

  it("is positive when the client runs behind the server", () => {
    expect(
      computeClockOffset({ clientSentAt: 1000, serverTime: 6050, clientReceivedAt: 1100 }),
    ).toBe(5000);
  });

  it("is negative when the client runs ahead of the server", () => {
    expect(
      computeClockOffset({ clientSentAt: 1000, serverTime: 1050 - 5000, clientReceivedAt: 1100 }),
    ).toBe(-5000);
  });

  it("splits the round trip evenly between the two legs", () => {
    // A 200ms round trip: the server's reply is treated as spoken 100ms after
    // the request left.
    expect(
      computeClockOffset({ clientSentAt: 1000, serverTime: 1100, clientReceivedAt: 1200 }),
    ).toBe(0);
  });

  it("handles an instantaneous exchange", () => {
    expect(computeClockOffset({ clientSentAt: 500, serverTime: 900, clientReceivedAt: 500 })).toBe(
      400,
    );
  });

  it("survives a clock large enough to be a real epoch timestamp", () => {
    const clientSentAt = 1_600_000_000_000;
    const serverTime = 1_700_000_000_000;
    const offset = computeClockOffset({
      clientSentAt,
      serverTime,
      clientReceivedAt: clientSentAt + 40,
    });
    expect(correctedNow(clientSentAt + 20, offset)).toBe(serverTime);
  });
});

describe("bestClockOffset", () => {
  const slowButAccurate: ClockSample = {
    clientSentAt: 0,
    serverTime: 5_000,
    clientReceivedAt: 2_000,
  };
  const fast: ClockSample = {
    clientSentAt: 10_000,
    serverTime: 15_010,
    clientReceivedAt: 10_020,
  };

  it("returns undefined when there is nothing to go on", () => {
    // Callers must decide what an unsynchronised clock means rather than
    // silently receiving a zero that looks like a perfect match.
    expect(bestClockOffset([])).toBeUndefined();
  });

  it("uses the only sample when there is one", () => {
    expect(bestClockOffset([fast])).toBe(computeClockOffset(fast));
  });

  it("prefers the fastest round trip, not the average", () => {
    expect(bestClockOffset([slowButAccurate, fast])).toBe(computeClockOffset(fast));
  });

  it("does not care what order the samples arrive in", () => {
    expect(bestClockOffset([fast, slowButAccurate])).toBe(bestClockOffset([slowButAccurate, fast]));
  });

  it("ignores a badly delayed sample entirely", () => {
    const delayed: ClockSample = {
      clientSentAt: 0,
      serverTime: 0,
      clientReceivedAt: 30_000,
    };
    expect(bestClockOffset([delayed, fast])).toBe(computeClockOffset(fast));
  });
});

describe("correctedNow", () => {
  it("shifts a client reading onto the server's clock", () => {
    expect(correctedNow(1000, 250)).toBe(1250);
    expect(correctedNow(1000, -250)).toBe(750);
  });

  it("is the identity when the clocks agree", () => {
    expect(correctedNow(1000, 0)).toBe(1000);
  });
});

describe("why this exists", () => {
  const STARTED = 1_700_000_000_000;
  const DURATION = 60_000;

  const room: RoomState = {
    code: "A2B3",
    players: [{ id: "p1", name: "Ada", connected: true }],
    currentSeatIndex: 0,
    direction: "cw",
    turnStartedAt: STARTED,
    turnDurationMs: DURATION,
    createdBy: "p1",
    createdAt: STARTED,
  };

  it("makes two devices with different clocks agree on the countdown", () => {
    // Ten seconds into the turn by the server's clock. One phone is 8s fast,
    // the other 3s slow — a completely ordinary amount of drift.
    const trueNow = STARTED + 10_000;
    const fastPhoneNow = trueNow + 8_000;
    const slowPhoneNow = trueNow - 3_000;

    // Uncorrected, they disagree by eleven seconds.
    expect(turnRemainingMs(room, fastPhoneNow)).toBe(42_000);
    expect(turnRemainingMs(room, slowPhoneNow)).toBe(53_000);

    // Each phone syncs: a 40ms round trip, answered at the midpoint.
    const fastOffset = computeClockOffset({
      clientSentAt: fastPhoneNow - 20,
      serverTime: trueNow,
      clientReceivedAt: fastPhoneNow + 20,
    });
    const slowOffset = computeClockOffset({
      clientSentAt: slowPhoneNow - 20,
      serverTime: trueNow,
      clientReceivedAt: slowPhoneNow + 20,
    });

    // Corrected, both read exactly what the server would.
    const serverReading = turnRemainingMs(room, trueNow);
    expect(serverReading).toBe(50_000);
    expect(turnRemainingMs(room, correctedNow(fastPhoneNow, fastOffset))).toBe(serverReading);
    expect(turnRemainingMs(room, correctedNow(slowPhoneNow, slowOffset))).toBe(serverReading);
  });
});
