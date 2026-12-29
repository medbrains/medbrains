import type { AuthzHealth } from "@medbrains/types";
import type { CheckStatus } from "./status";

const ENGINES: Record<string, string> = {
  postgres: "PostgreSQL relation tuples",
  spicedb: "SpiceDB",
  "spicedb+outbox": "SpiceDB with PostgreSQL outbox",
};

const DEFAULT_DETAIL = "Answers allow, deny or unknown — an outage is never a refusal.";

/** Format a count with a singular or plural noun. */
function plural(count: number, singular: string): string {
  return `${count} ${singular}${count === 1 ? "" : "s"}`;
}

/** Format an ISO timestamp in deterministic UTC text for operator diagnostics. */
function formatUtcTimestamp(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  return `${parsed.toISOString().replace("T", " ").slice(0, 19)} UTC`;
}

/** Format the pending-revocation note, if any revocations await SpiceDB sync. */
function revocationNote(count: number): string | null {
  return count > 0
    ? `${plural(count, "revocation")} pending SpiceDB sync — PostgreSQL answers alone until drained`
    : null;
}

/** Format the fallback telemetry note, if SpiceDB has fallen back since boot. */
function fallbackNote(count: number, lastAt: string | null): string | null {
  if (count <= 0) {
    return null;
  }
  const when = lastAt ? ` (last ${formatUtcTimestamp(lastAt)})` : "";
  return `fell back to PostgreSQL ${plural(count, "time")}${when}`;
}

/** Format the pending-grants note, if active grants await SpiceDB sync. */
function grantNote(count: number): string | null {
  return count > 0 ? `${plural(count, "grant")} queued for SpiceDB` : null;
}

/** Collect non-empty operator notes for the current authorisation health snapshot. */
function collectNotes(health?: AuthzHealth): string[] {
  return [
    revocationNote(health?.pending_revocations ?? 0),
    fallbackNote(health?.fallback_count ?? 0, health?.last_fallback_at ?? null),
    grantNote(health?.pending_grants ?? 0),
  ].filter((note): note is string => note !== null);
}

/** Summarise the authorisation engine, fallback state, and pending outbox backlog. */
export function authzStatus(backend: string, health?: AuthzHealth): CheckStatus {
  const engine = ENGINES[backend];
  if (!engine) {
    return {
      label: "Unrecognised",
      tone: "warning",
      detail: `The engine reports itself as "${backend}".`,
    };
  }
  const notes = collectNotes(health);
  const revocations = health?.pending_revocations ?? 0;
  const fallbacks = health?.fallback_count ?? 0;
  if (revocations > 0 || fallbacks > 0) {
    return {
      label: revocations > 0 ? `${engine} · revocations pending` : `${engine} · fallback active`,
      tone: "warning",
      detail: `${notes.join("; ")}.`,
    };
  }
  return {
    label: engine,
    tone: "info",
    detail: notes.length > 0 ? `${notes.join("; ")}. ${DEFAULT_DETAIL}` : DEFAULT_DETAIL,
  };
}
