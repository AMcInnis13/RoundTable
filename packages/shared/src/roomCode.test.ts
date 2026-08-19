import { describe, expect, it } from "vitest";

import {
  generateRoomCode,
  isValidRoomCode,
  normalizeRoomCode,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
} from "./roomCode";

/** Feeds a fixed byte sequence, so generation becomes deterministic. */
function bytesFrom(sequence: readonly number[]): (count: number) => Uint8Array {
  let cursor = 0;
  return (count) => {
    const slice = sequence.slice(cursor, cursor + count);
    cursor += count;
    return Uint8Array.from(slice);
  };
}

describe("ROOM_CODE_ALPHABET", () => {
  it("excludes every character confusable by eye or ear", () => {
    for (const excluded of ["0", "O", "1", "I", "L", "U"]) {
      expect(ROOM_CODE_ALPHABET).not.toContain(excluded);
    }
  });

  it("has no duplicate characters", () => {
    expect(new Set(ROOM_CODE_ALPHABET).size).toBe(ROOM_CODE_ALPHABET.length);
  });
});

describe("generateRoomCode", () => {
  it("produces a code of the configured length", () => {
    expect(generateRoomCode()).toHaveLength(ROOM_CODE_LENGTH);
  });

  it("honours an explicit length", () => {
    expect(generateRoomCode({ length: 8 })).toHaveLength(8);
  });

  it("only ever emits alphabet characters", () => {
    for (let i = 0; i < 200; i += 1) {
      for (const char of generateRoomCode()) {
        expect(ROOM_CODE_ALPHABET).toContain(char);
      }
    }
  });

  it("produces codes that pass its own validator", () => {
    for (let i = 0; i < 100; i += 1) {
      expect(isValidRoomCode(generateRoomCode())).toBe(true);
    }
  });

  it("maps bytes to the alphabet deterministically", () => {
    // 0 -> index 0, 1 -> index 1, 30 -> index 0 (wraps), 59 -> index 29.
    const code = generateRoomCode({ length: 4, randomBytes: bytesFrom([0, 1, 30, 59]) });
    expect(code).toBe(
      ROOM_CODE_ALPHABET.charAt(0) +
        ROOM_CODE_ALPHABET.charAt(1) +
        ROOM_CODE_ALPHABET.charAt(0) +
        ROOM_CODE_ALPHABET.charAt(29),
    );
  });

  it("rejects biased bytes instead of folding them in", () => {
    // 240..255 are at or above the largest multiple of 30 under 256. Using them
    // would over-represent the first 16 characters, so they must be skipped.
    const code = generateRoomCode({
      length: 2,
      randomBytes: bytesFrom([240, 255, 250, 0, 1]),
    });
    expect(code).toBe(ROOM_CODE_ALPHABET.charAt(0) + ROOM_CODE_ALPHABET.charAt(1));
  });

  it("retries when the caller reports a collision", () => {
    const seen: string[] = [];
    const code = generateRoomCode({
      isTaken: (candidate) => {
        seen.push(candidate);
        return seen.length < 3; // first two collide, third is free
      },
    });
    expect(seen).toHaveLength(3);
    expect(seen[2]).toBe(code);
  });

  it("throws once maxAttempts collisions occur in a row", () => {
    expect(() => generateRoomCode({ isTaken: () => true, maxAttempts: 5 })).toThrow(
      /Could not find an unused room code in 5 attempts/,
    );
  });

  it("refuses to generate when the random source yields nothing usable", () => {
    expect(() => generateRoomCode({ randomBytes: () => Uint8Array.from([255]) })).toThrow(
      /no usable bytes/,
    );
  });

  it("does not repeat itself across many draws", () => {
    const codes = new Set(Array.from({ length: 500 }, () => generateRoomCode()));
    // 810,000 possibilities: 500 draws colliding more than a handful of times
    // would mean the randomness is broken.
    expect(codes.size).toBeGreaterThan(495);
  });
});

describe("normalizeRoomCode", () => {
  it("uppercases what the player typed", () => {
    expect(normalizeRoomCode("abcd")).toBe("ABCD");
  });

  it("strips surrounding and interior whitespace", () => {
    expect(normalizeRoomCode("  AB CD \n")).toBe("ABCD");
  });

  it("strips hyphens people copy off the screen", () => {
    expect(normalizeRoomCode("AB-CD")).toBe("ABCD");
  });

  it("leaves an already-clean code untouched", () => {
    expect(normalizeRoomCode("A2B3")).toBe("A2B3");
  });
});

describe("isValidRoomCode", () => {
  it("accepts a well-formed code", () => {
    expect(isValidRoomCode("A2B3")).toBe(true);
  });

  it("accepts what a player actually types", () => {
    expect(isValidRoomCode(" a2-b3 ")).toBe(true);
  });

  it("rejects the wrong length", () => {
    expect(isValidRoomCode("A2B")).toBe(false);
    expect(isValidRoomCode("A2B3C")).toBe(false);
  });

  it("rejects characters outside the alphabet", () => {
    for (const excluded of ["0", "O", "1", "I", "L", "U"]) {
      expect(isValidRoomCode(`A2B${excluded}`)).toBe(false);
    }
  });

  it("rejects an empty string", () => {
    expect(isValidRoomCode("")).toBe(false);
  });
});
