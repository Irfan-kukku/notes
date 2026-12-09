import { describe, it } from "vitest";

/**
 * Contract only. These scenarios intentionally remain skipped until
 * PairingRecoveryService and its injected dependency contract are implemented.
 * Do not change these to passing tests by weakening their assertions.
 */
describe.skip("PairingRecoveryService contract (not implemented)", () => {
  it("invalid secret changes nothing", () => {});
  it("expired challenge changes nothing", () => {});
  it("reused challenge changes nothing", () => {});
  it("changed configuration fingerprint prevents reset", () => {});
  it("missing privatePair/config produces no backup or deletion", () => {});
  it("backup-write failure prevents deletion", () => {});
  it("concurrent confirmation permits exactly one success", () => {});
  it("successful confirmation backs up the complete config before deletion", () => {});
  it("existing conversations remain unchanged", () => {});
  it("claim-cleanup failure reports partial success without undoing the committed backup", () => {});
  it("unrelated custom claims survive device-claim cleanup", () => {});
  it("secrets, device IDs, UIDs, pairing codes and config contents never appear in logs", () => {});
});
