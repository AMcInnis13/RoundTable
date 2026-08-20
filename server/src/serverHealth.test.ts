import { afterEach, describe, expect, it } from "vitest";

import { createRoundTableServer } from "./createServer";
import type { RoundTableServer } from "./createServer";
import { findLanAddresses } from "./lanAddress";
import type { NetworkInterfaceMap } from "./lanAddress";

let running: RoundTableServer | undefined;

/**
 * Starts a server on an ephemeral port and returns its base URL.
 *
 * Port 0 rather than a fixed number so suites never collide with each other or
 * with a dev server the developer left running.
 */
async function start(): Promise<string> {
  const server = createRoundTableServer();
  running = server;

  await new Promise<void>((resolve) => {
    server.httpServer.listen(0, "127.0.0.1", resolve);
  });

  const address = server.httpServer.address();
  if (address === null || typeof address === "string") {
    throw new Error("server did not bind a TCP port");
  }
  return `http://127.0.0.1:${String(address.port)}`;
}

afterEach(async () => {
  const server = running;
  running = undefined;
  if (!server) return;
  // Closing io also closes the HTTP server it was attached to. Leaving either
  // open would hang the test run on open handles.
  await new Promise<void>((resolve) => {
    server.io.close(() => {
      resolve();
    });
  });
});

describe("GET /health", () => {
  it("responds 200", async () => {
    const baseUrl = await start();
    const response = await fetch(`${baseUrl}/health`);
    expect(response.status).toBe(200);
  });

  it("reports status ok as JSON", async () => {
    const baseUrl = await start();
    const response = await fetch(`${baseUrl}/health`);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({ status: "ok" });
  });

  it("stays cheap enough to be polled", async () => {
    // Northflank polls this continuously (T-024). If it ever starts touching
    // room state, this is the test that should get harder to keep passing.
    const baseUrl = await start();
    const responses = await Promise.all(
      Array.from({ length: 20 }, () => fetch(`${baseUrl}/health`)),
    );
    expect(responses.every((r) => r.status === 200)).toBe(true);
  });
});

describe("HTTP surface", () => {
  it("404s an unknown route rather than hanging", async () => {
    const baseUrl = await start();
    const response = await fetch(`${baseUrl}/not-a-route`);
    expect(response.status).toBe(404);
  });
});

describe("Socket.io attachment", () => {
  it("answers an engine.io handshake on the same port", async () => {
    // Bootstrap only — no event handlers are registered until T-011. This
    // asserts the transport is mounted and sharing the HTTP server, which is
    // the part T-011 depends on.
    const baseUrl = await start();
    const response = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling`);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("sid");
  });
});

describe("findLanAddresses", () => {
  const interfaces: NetworkInterfaceMap = {
    lo: [
      {
        address: "127.0.0.1",
        netmask: "255.0.0.0",
        family: "IPv4",
        mac: "00:00:00:00:00:00",
        internal: true,
        cidr: "127.0.0.1/8",
      },
    ],
    "Wi-Fi": [
      {
        address: "192.168.1.42",
        netmask: "255.255.255.0",
        family: "IPv4",
        mac: "aa:bb:cc:dd:ee:ff",
        internal: false,
        cidr: "192.168.1.42/24",
      },
      {
        address: "fe80::1",
        netmask: "ffff:ffff:ffff:ffff::",
        family: "IPv6",
        mac: "aa:bb:cc:dd:ee:ff",
        internal: false,
        cidr: "fe80::1/64",
        scopeid: 5,
      },
    ],
    Ethernet: undefined,
  };

  it("returns the address a phone can actually reach", () => {
    expect(findLanAddresses(interfaces)).toEqual(["192.168.1.42"]);
  });

  it("drops loopback, which is the address people wrongly type into a phone", () => {
    expect(findLanAddresses(interfaces)).not.toContain("127.0.0.1");
  });

  it("drops IPv6", () => {
    expect(findLanAddresses(interfaces)).not.toContain("fe80::1");
  });

  it("tolerates an interface with no entries", () => {
    expect(() => findLanAddresses(interfaces)).not.toThrow();
  });

  it("returns empty rather than throwing when there is no network at all", () => {
    expect(findLanAddresses({})).toEqual([]);
  });
});
