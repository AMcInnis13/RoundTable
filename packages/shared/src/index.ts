// Package entry point for @roundtable/shared.
//
// Everything the server and app share lives behind this barrel: the room and
// player types, the typed socket event contract, and the pure domain logic for
// seats, turn order, direction, and the turn timer.
//
// Re-exports use `export type` because `verbatimModuleSyntax` is on — Metro and
// Babel erase types per-file, so type-only exports must say so explicitly.
// Domain modules from T-006 onward are re-exported here as values.

export type { Direction, Player, PlayerId, RoomCode, RoomState } from "./types";

export type {
  Ack,
  ClientToServerEvents,
  JoinedRoom,
  RoomError,
  RoomErrorCode,
  ServerToClientEvents,
} from "./events";

export {
  generateRoomCode,
  isValidRoomCode,
  MAX_GENERATE_ATTEMPTS,
  normalizeRoomCode,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
} from "./roomCode";
export type { GenerateRoomCodeOptions } from "./roomCode";

export {
  createRoom,
  currentPlayer,
  findSeatIndex,
  joinRoom,
  leaveRoom,
  MAX_PLAYERS_PER_ROOM,
  setPlayerConnected,
} from "./roomReducer";
export type { CreateRoomInput, RoomMember } from "./roomReducer";

export {
  firstConnectedSeat,
  nextSeatIndex,
  nextTurn,
  oppositeDirection,
  previousTurn,
  reverseDirection,
} from "./turnLogic";

export {
  isTurnExpired,
  startTurn,
  turnElapsedMs,
  turnEndsAt,
  turnOvertimeMs,
  turnRemainingMs,
} from "./turnTimer";

export { bestClockOffset, computeClockOffset, correctedNow, roundTripMs } from "./clockSync";
export type { ClockSample } from "./clockSync";
