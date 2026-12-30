import { describe, expect, it } from "vitest";
import { authzStatus } from "./authz-status";
import { auditChainStatus, rlsStatus } from "./status";

const NOW = Date.parse("2026-11-01T12:00:00Z");
const verdict = (completed_at: string, valid = true) => ({
  completed_at,
  valid,
  rows_checked: 1200,
  broken_at: valid ? null : "b0b0b0b0-0000-0000-0000-000000000001",
});

describe("audit chain status", () => {
  it("never reads a missing verdict as healthy", () => {
    expect(auditChainStatus(null, NOW).tone).toBe("warning");
  });
  it("calls a broken chain broken and names where", () => {
    const status = auditChainStatus(verdict("2026-11-01T02:00:00Z", false), NOW);
    expect(status.tone).toBe("danger");
    expect(status.detail).toContain("b0b0b0b0");
  });
  it("flags a verdict the nightly job has not refreshed in two days", () => {
    expect(auditChainStatus(verdict("2026-10-29T02:00:00Z"), NOW).label).toBe("Out of date");
  });
  it("shows a fresh valid verdict as verified", () => {
    expect(auditChainStatus(verdict("2026-11-01T02:00:00Z"), NOW).tone).toBe("success");
  });
});

describe("row level security status", () => {
  it("is danger when the request role bypasses RLS", () => {
    expect(rlsStatus({ role: "medbrains", enforced: false }).tone).toBe("danger");
    expect(rlsStatus({ role: "medbrains_app", enforced: true }).tone).toBe("success");
  });
});

describe("authorisation engine status", () => {
  it("recognises spicedb+outbox as a healthy configured engine", () => {
    const status = authzStatus("spicedb+outbox", {
      backend: "spicedb+outbox",
      pending_revocations: 0,
      pending_grants: 0,
      fallback_count: 0,
      last_fallback_at: null,
    });
    expect(status.label).toBe("SpiceDB with PostgreSQL outbox");
    expect(status.tone).toBe("info");
  });

  it("warns when revocations are waiting to reach SpiceDB", () => {
    const status = authzStatus("spicedb+outbox", {
      backend: "spicedb+outbox",
      pending_revocations: 3,
      pending_grants: 1,
      fallback_count: 0,
      last_fallback_at: null,
    });
    expect(status.tone).toBe("warning");
    expect(status.label).toContain("revocations pending");
    expect(status.detail).toContain("3 revocations pending SpiceDB sync");
    expect(status.detail).toContain("1 grant queued");
  });

  it("warns when SpiceDB fell back to PostgreSQL", () => {
    const status = authzStatus("spicedb+outbox", {
      backend: "spicedb+outbox",
      pending_revocations: 0,
      pending_grants: 0,
      fallback_count: 2,
      last_fallback_at: "2026-12-15T04:00:00Z",
    });
    expect(status.tone).toBe("warning");
    expect(status.label).toContain("fallback active");
    expect(status.detail).toContain("fell back to PostgreSQL 2 times");
    expect(status.detail).toContain("2026-12-15 04:00:00 UTC");
  });

  it("shows pending grants as info when no revocations or fallbacks occurred", () => {
    const status = authzStatus("spicedb+outbox", {
      backend: "spicedb+outbox",
      pending_revocations: 0,
      pending_grants: 2,
      fallback_count: 0,
      last_fallback_at: null,
    });
    expect(status.tone).toBe("info");
    expect(status.detail).toContain("2 grants queued for SpiceDB");
  });

  it("handles singular fallback count without a timestamp or with a raw timestamp", () => {
    const noTs = authzStatus("spicedb+outbox", {
      backend: "spicedb+outbox",
      pending_revocations: 0,
      pending_grants: 0,
      fallback_count: 1,
      last_fallback_at: null,
    });
    expect(noTs.detail).toContain("fell back to PostgreSQL 1 time.");

    const rawTs = authzStatus("spicedb+outbox", {
      backend: "spicedb+outbox",
      pending_revocations: 0,
      pending_grants: 0,
      fallback_count: 1,
      last_fallback_at: "not-a-date",
    });
    expect(rawTs.detail).toContain("(last not-a-date)");
  });

  it("flags an unrecognised backend", () => {
    expect(authzStatus("custom").tone).toBe("warning");
  });
});
