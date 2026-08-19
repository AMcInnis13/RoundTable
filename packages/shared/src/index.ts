// Package entry point for @roundtable/shared.
//
// Everything the server and app share lives behind this barrel: the room and
// player types, the typed socket event contract, and the pure domain logic for
// seats, turn order, direction, and the turn timer.
//
// Deliberately empty for now — T-005 defines the types and event contract, and
// T-006 through T-009 add the domain modules that get re-exported here. T-002
// only establishes the package and its strict TypeScript configuration.

export {};
