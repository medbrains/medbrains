/** Live 1-click hospital readiness probe service for Control Plane Go-live SOPs (CP-3). */
import { adminApi } from "@medbrains/api/modules/admin";
import { setupApi } from "@medbrains/api/modules/setup";
import type { CompletenessCheck, DomainStatus, InfraStatus, SystemHealth } from "@medbrains/types";
import { useMutation } from "@tanstack/react-query";

export type ReadinessLevel = "ok" | "warn" | "fail";
export interface LiveReadinessCheck {
  id: string;
  label: string;
  level: ReadinessLevel;
  detail: string;
  fix: string | null;
}
export interface LiveReadinessReport {
  checkedAtIso: string;
  deployMode: string | null;
  secretsBackend: string | null;
  serverVersion: string | null;
  checks: LiveReadinessCheck[];
}

const NO_DOMAIN: LiveReadinessCheck = {
  id: "domain-dns",
  label: "Domain & mail DNS",
  level: "ok",
  detail: "No custom mail domain configured (optional for LAN / external SMTP).",
  fix: null,
};

/** Converts a rejected PromiseSettledResult into a readable error reason. */
function reasonText(err: unknown): string {
  return err instanceof Error ? err.message : "Endpoint unreachable";
}

/** Maps backend InfraStatus preflight findings into readiness rows. */
function buildInfraChecks(res: PromiseSettledResult<InfraStatus>): LiveReadinessCheck[] {
  if (res.status === "rejected") {
    return [
      {
        id: "infra-status",
        label: "Server preflight & secrets",
        level: "fail",
        detail: reasonText(res.reason),
        fix: "Verify backend connectivity and admin.settings.general.manage permission.",
      },
    ];
  }
  const { startup_checks, secrets_backend, deploy_mode } = res.value;
  if (startup_checks.length === 0) {
    return [
      {
        id: "infra-preflight",
        label: "Server preflight & secrets",
        level: "ok",
        detail: `Deploy mode: ${deploy_mode} · Secrets: ${secrets_backend}`,
        fix: null,
      },
    ];
  }
  return startup_checks.map((c, i) => ({
    id: `startup-${i}-${c.check}`,
    label: `Preflight: ${c.check}`,
    level: c.level,
    detail: c.detail,
    fix: c.fix,
  }));
}

/** Maps database migration & setup health response into one readiness row. */
function buildHealthCheck(res: PromiseSettledResult<SystemHealth>): LiveReadinessCheck {
  if (res.status === "rejected") {
    return {
      id: "system-health",
      label: "Database & migrations",
      level: "fail",
      detail: reasonText(res.reason),
      fix: "Run database migrations and confirm PostgreSQL connectivity.",
    };
  }
  const ok = res.value.migrations_applied > 0;
  return {
    id: "system-health",
    label: "Database & migrations",
    level: ok ? "ok" : "warn",
    detail: `${res.value.migrations_applied} migrations applied · ${res.value.modules} modules enabled`,
    fix: ok ? null : "Apply database migrations before clinical go-live.",
  };
}

/** Maps hospital completeness counts into one readiness row. */
function buildCompletenessCheck(res: PromiseSettledResult<CompletenessCheck>): LiveReadinessCheck {
  if (res.status === "rejected") {
    return {
      id: "his-completeness",
      label: "Hospital setup masters",
      level: "fail",
      detail: reasonText(res.reason),
      fix: "Open HIS setup tab to seed departments, roles, and staff accounts.",
    };
  }
  const c = res.value;
  const ready = c.departments > 0 && c.users > 0 && c.roles > 0;
  return {
    id: "his-completeness",
    label: "Hospital setup masters",
    level: ready ? "ok" : "warn",
    detail: `${c.departments} departments · ${c.users} staff · ${c.roles} roles · ${c.services} services · ${c.locations} locations`,
    fix: ready ? null : "Seed clinical departments and add at least one active staff account.",
  };
}

/** Maps optional tenant domain & mail DNS status into one readiness row. */
function buildDomainCheck(res: PromiseSettledResult<DomainStatus>): LiveReadinessCheck {
  if (res.status === "rejected") {
    const err = res.reason;
    const msg = reasonText(err);
    if (
      err &&
      typeof err === "object" &&
      "status" in err &&
      err.status === 400 &&
      /custom domain/i.test(msg)
    ) {
      return NO_DOMAIN;
    }
    return {
      id: "domain-dns",
      label: "Domain & mail DNS",
      level: "warn",
      detail: `Optional check unavailable: ${msg}`,
      fix: "Configure domain or external SMTP in Domains & email if using custom mail.",
    };
  }
  if (!res.value.domain) return NO_DOMAIN;
  const ok = res.value.all_ok;
  return {
    id: "domain-dns",
    label: `Domain & mail DNS (${res.value.domain})`,
    level: ok ? "ok" : "warn",
    detail: ok ? "All required app & mail DNS records verified." : "DNS records still propagating.",
    fix: ok ? null : "Verify MX, SPF -all, DKIM, and DMARC p=reject in Domains & email.",
  };
}

/** Runs all live hospital readiness probes in parallel and returns a structured report. */
export async function runLiveReadinessChecks(): Promise<LiveReadinessReport> {
  const [infra, health, completeness, domain] = await Promise.allSettled([
    adminApi.getInfraStatus(),
    setupApi.systemHealth(),
    setupApi.completenessCheck(),
    adminApi.getDomainStatus(),
  ]);
  return {
    checkedAtIso: new Date().toISOString(),
    deployMode: infra.status === "fulfilled" ? infra.value.deploy_mode : null,
    secretsBackend: infra.status === "fulfilled" ? infra.value.secrets_backend : null,
    serverVersion: health.status === "fulfilled" ? (health.value.server_version ?? null) : null,
    checks: [
      ...buildInfraChecks(infra),
      buildHealthCheck(health),
      buildCompletenessCheck(completeness),
      buildDomainCheck(domain),
    ],
  };
}

/** TanStack Query mutation executing the live 1-click readiness check suite. */
export function useRunLiveReadinessMutation() {
  return useMutation({ mutationFn: runLiveReadinessChecks });
}
