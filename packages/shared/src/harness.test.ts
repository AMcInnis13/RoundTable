import { describe, expect, it } from "vitest";

// Harness smoke test. This exists only to prove the Vitest runner is wired up
// and can discover, execute, and report tests in this workspace — there is no
// domain logic to test until T-005 defines the types and T-006 onward add the
// modules. Delete this file once real suites exist.
describe("test harness", () => {
  it("discovers and runs tests in packages/shared", () => {
    expect(true).toBe(true);
  });
});
