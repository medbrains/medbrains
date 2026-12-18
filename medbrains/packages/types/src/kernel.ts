/** The nightly audit-chain job's last verdict (`audit_chain_verifications`). */
export interface ChainVerdict {
  completed_at: string | null;
  valid: boolean;
  rows_checked: number;
  broken_at: string | null;
}

/** The database role requests run as, and whether row level security binds it. */
export interface RlsMode {
  role: string;
  enforced: boolean;
}

/** One crate and how far it has moved onto the kernel facade. */
export interface FacadeCrate {
  name: string;
  status: "on_facade" | "partial" | "not_yet";
}

/** Operator view of the authorization engine, fallbacks, and outbox backlog. */
export interface AuthzHealth {
  /** Active engine label (`postgres`, `spicedb`, or `spicedb+outbox`). */
  backend: string;
  /** Revoked tuples still waiting to be removed from SpiceDB. */
  pending_revocations: number;
  /** Active tuples still waiting to be written to SpiceDB. */
  pending_grants: number;
  /** Total times SpiceDB failed and PostgreSQL answered instead since boot. */
  fallback_count: number;
  /** ISO-8601 UTC timestamp of the most recent fallback, or null if none. */
  last_fallback_at: string | null;
}

/** `GET /api/admin/kernel` — kernel health for operators (RFC-HOSPITAL-OS K1). */
export interface KernelHealth {
  /** Null when the chain has never been verified. */
  audit_chain: ChainVerdict | null;
  rls: RlsMode;
  /** `postgres`, `spicedb`, or `spicedb+outbox`. */
  authz_backend: string;
  /** Engine, fallback telemetry, and pending outbox backlog for operators. */
  authz?: AuthzHealth;
  /** Scopes the config resolver reads today, most specific first. */
  config_scopes: string[];
  crates: FacadeCrate[];
}
