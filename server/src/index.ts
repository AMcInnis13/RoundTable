/**
 * Entry point. The only place that binds a port.
 *
 * Run with `npm run dev -w @roundtable/server`.
 */

import { createRoundTableServer } from "./createServer";
import { findLanAddresses } from "./lanAddress";

/** T-021 formalises configuration; this is the minimum needed to listen. */
const DEFAULT_PORT = 3000;
const port = Number(process.env["PORT"] ?? DEFAULT_PORT);

/**
 * Binding `0.0.0.0` rather than the default is the whole point during local
 * development: bound to loopback, the server is unreachable from a phone on the
 * same wifi, and the failure looks identical to the server being down.
 */
const HOST = "0.0.0.0";

const { httpServer } = createRoundTableServer();

httpServer.listen(port, HOST, () => {
  const addresses = findLanAddresses();

  console.log(`RoundTable server listening on ${HOST}:${String(port)}`);
  console.log(`  local:   http://localhost:${String(port)}/health`);

  if (addresses.length === 0) {
    console.log("  network: no external IPv4 interface found — phones cannot reach this host");
  } else {
    for (const address of addresses) {
      console.log(`  network: http://${address}:${String(port)}/health`);
    }
  }
});
