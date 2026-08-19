/**
 * Room code generation, validation, and normalisation.
 *
 * The code is the entire join mechanism: one player reads it aloud, everyone
 * else types it. That single sentence drives every decision in this file — the
 * alphabet exists to survive being spoken across a noisy table, and the
 * normaliser exists because nobody types the way the code was generated.
 */

import type { RoomCode } from "./types";

/**
 * Excludes characters that are confusable by eye or by ear:
 * `0`/`O`, `1`/`I`/`L`. Also excludes `U`, which keeps generated codes from
 * spelling words nobody wants to read out at a table.
 *
 * 30 characters, so a 4-character code has 810,000 possibilities.
 */
export const ROOM_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";

/**
 * Kept as a named constant because T-032 raises it once the server is public
 * and codes become guessable by strangers rather than only by people already
 * on your wifi. That should be a one-line change, not an algorithm change.
 */
export const ROOM_CODE_LENGTH = 4;

/** Collision retries before giving up. Exhausting this means the space is full. */
export const MAX_GENERATE_ATTEMPTS = 100;

export interface GenerateRoomCodeOptions {
  readonly length?: number;
  /**
   * Caller-supplied collision check — the generator has no room registry of
   * its own and stays a pure function of its inputs.
   */
  readonly isTaken?: (code: RoomCode) => boolean;
  /** Injectable for tests. Defaults to the platform CSPRNG. */
  readonly randomBytes?: (count: number) => Uint8Array;
  readonly maxAttempts?: number;
}

function defaultRandomBytes(count: number): Uint8Array {
  // `lib` is ES2022 with no DOM, so Web Crypto is not in the ambient types.
  // Reached through a narrow local type rather than widening the whole project.
  const host = globalThis as {
    crypto?: { getRandomValues?: <T extends ArrayBufferView>(array: T) => T };
  };
  const webcrypto = host.crypto;
  if (!webcrypto || typeof webcrypto.getRandomValues !== "function") {
    throw new Error(
      "No CSPRNG available: globalThis.crypto.getRandomValues is missing. " +
        "Room codes must not fall back to Math.random — on a public server that " +
        "would make them predictable.",
    );
  }
  // Called as a method rather than through `.call`, which would erase the
  // generic and widen the result back to ArrayBufferView.
  return webcrypto.getRandomValues(new Uint8Array(count));
}

/**
 * Builds one candidate code with rejection sampling.
 *
 * Mapping a byte onto a 30-character alphabet with a bare `% 30` would bias the
 * first 16 characters, because 256 is not a multiple of 30. Bytes at or above
 * the largest multiple of 30 under 256 are discarded instead.
 */
function randomCode(length: number, randomBytes: (count: number) => Uint8Array): RoomCode {
  const alphabetSize = ROOM_CODE_ALPHABET.length;
  const unbiasedLimit = 256 - (256 % alphabetSize);

  let code = "";
  // Bounded so a pathological randomBytes cannot spin forever.
  for (let round = 0; code.length < length && round < MAX_GENERATE_ATTEMPTS; round += 1) {
    for (const byte of randomBytes(length - code.length)) {
      if (byte >= unbiasedLimit) continue;
      code += ROOM_CODE_ALPHABET.charAt(byte % alphabetSize);
      if (code.length === length) break;
    }
  }

  if (code.length < length) {
    throw new Error("Random source produced no usable bytes for a room code.");
  }
  return code;
}

/**
 * Generates a room code not already in use, according to the caller's check.
 *
 * @throws if `maxAttempts` collisions occur in a row.
 */
export function generateRoomCode(options: GenerateRoomCodeOptions = {}): RoomCode {
  const {
    length = ROOM_CODE_LENGTH,
    isTaken = () => false,
    randomBytes = defaultRandomBytes,
    maxAttempts = MAX_GENERATE_ATTEMPTS,
  } = options;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const code = randomCode(length, randomBytes);
    if (!isTaken(code)) return code;
  }

  throw new Error(
    `Could not find an unused room code in ${String(maxAttempts)} attempts. ` +
      "The code space is likely exhausted — raise ROOM_CODE_LENGTH.",
  );
}

/**
 * Makes a typed code comparable to a generated one.
 *
 * People type lowercase, paste trailing spaces, and insert hyphens they saw on
 * screen. None of that should read as a wrong code, so all of it is stripped
 * before comparison rather than rejected.
 */
export function normalizeRoomCode(input: string): string {
  return input.replace(/[\s-]/g, "").toUpperCase();
}

/** True if `input` is a well-formed code, after normalisation. */
export function isValidRoomCode(input: string): boolean {
  const normalized = normalizeRoomCode(input);
  if (normalized.length !== ROOM_CODE_LENGTH) return false;
  return [...normalized].every((char) => ROOM_CODE_ALPHABET.includes(char));
}
