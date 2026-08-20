/**
 * Finding the address a phone on the same wifi can actually reach.
 *
 * Only matters for local development. In production the server sits behind a
 * hostname (T-024) and none of this runs — but during development the single
 * most common failure is typing `localhost` into a phone, which resolves to the
 * phone itself and fails in a way that looks like the server is down.
 */

import { networkInterfaces } from "node:os";
import type { NetworkInterfaceInfo } from "node:os";

export type NetworkInterfaceMap = Readonly<
  Record<string, readonly NetworkInterfaceInfo[] | undefined>
>;

/**
 * Every non-internal IPv4 address this machine is reachable on.
 *
 * Interfaces are injectable so this is testable without depending on whatever
 * network the test machine happens to be sitting on. IPv6 and loopback are
 * dropped because neither helps someone typing an address into a phone.
 */
export function findLanAddresses(interfaces: NetworkInterfaceMap = networkInterfaces()): string[] {
  return Object.values(interfaces)
    .flatMap((entries) => entries ?? [])
    .filter((entry) => entry.family === "IPv4" && !entry.internal)
    .map((entry) => entry.address);
}
