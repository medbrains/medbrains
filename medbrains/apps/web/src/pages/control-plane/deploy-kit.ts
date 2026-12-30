/** Hospital deployment kit generator matching deploy/onprem/.env.example and deploy/helm values.yaml (CP-2d.2). */
import type { InfraSizingInput } from "@medbrains/api/modules/control-plane";
import type { DeploymentMode } from "./deployment-topology";

export interface DeployKitOptions {
  mode: DeploymentMode;
  facilityName: string;
  scale: InfraSizingInput;
  includeStalwartMail: boolean;
}

/** Sanitizes a hospital name into a safe lowercase RFC-1123 hostname slug (no YAML/shell injection). */
export function sanitizeHostSlug(raw: string): string {
  const parts = raw
    .trim()
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  let out = parts.join("-").slice(0, 40);
  while (out.endsWith("-")) out = out.slice(0, -1);
  return out || "hospital";
}

/** Builds a standalone single-server .env file matching deploy/onprem/.env.example with zero secrets. */
export function buildStandaloneEnvFile(opts: DeployKitOptions): string {
  const slug = sanitizeHostSlug(opts.facilityName);
  const lines = [
    `# MedBrains Standalone Single Server (.env) — generated for ${slug}`,
    `# Scale: ${opts.scale.campuses} campus(es), ${opts.scale.total_beds} beds, ${opts.scale.clinical_seats} seats`,
    "# Launch: docker compose --env-file medbrains-standalone.env -f deploy/onprem/docker-compose.yml up -d",
    "",
    "# Generate a strong password (never commit secrets): openssl rand -base64 32",
    "POSTGRES_PASSWORD=",
    "WEB_DIST=../../apps/web/dist",
    "POSTGRES_DB=medbrains",
    "POSTGRES_USER=medbrains",
    "MEDBRAINS_IMAGE=medbrains-server:local",
    "RUST_LOG=medbrains=info,tower_http=warn",
    "S3_ENDPOINT=",
    "S3_BUCKET=",
    "S3_REGION=",
    "S3_ACCESS_KEY_ID=",
    "S3_SECRET_ACCESS_KEY=",
  ];
  if (opts.includeStalwartMail) {
    lines.push(
      "",
      "# Opt-in Hardened Stalwart Mail (v0.15.5, loopback admin, TLS 1.3 submission):",
      '#   STALWART_ADMIN_SECRET="$(openssl rand -hex 32)" docker compose -f deploy/mail/docker-compose.yml up -d',
    );
  }
  return `${lines.join("\n")}\n`;
}

/** Builds a scalable Kubernetes Helm values.yaml matching deploy/helm/medbrains-server/values.yaml. */
export function buildHelmValuesYaml(opts: DeployKitOptions): string {
  const slug = sanitizeHostSlug(opts.facilityName);
  const minReplicas = Math.min(8, Math.max(2, opts.scale.campuses + 1));
  const maxReplicas = Math.min(
    16,
    Math.max(minReplicas + 2, Math.ceil(opts.scale.total_beds / 50) * 2),
  );
  const memLimit = opts.scale.total_beds >= 250 || opts.scale.has_radiology_pacs ? "4Gi" : "2Gi";
  const cpuLimit = opts.scale.total_beds >= 250 ? "3000m" : "2000m";
  const lines = [
    `# MedBrains Scalable Cluster Helm values — generated for ${slug}`,
    `# Scale: ${opts.scale.campuses} campus(es), ${opts.scale.total_beds} beds, ${opts.scale.clinical_seats} seats (HA)`,
    "# Launch: helm upgrade --install medbrains deploy/helm/medbrains-server -n medbrains --create-namespace -f medbrains-helm-values.yaml",
    `replicaCount: ${minReplicas}`,
    "ingress:",
    "  enabled: true",
    "  className: nginx",
    `  host: hims.${slug}.org`,
    "  tls:",
    "    enabled: true",
    "    secretName: medbrains-tls",
    "database:",
    '  url: ""',
    '  existingSecret: "medbrains-db-secret"',
    "  existingSecretKey: DATABASE_URL",
    "config:",
    `  domain: "hims.${slug}.org"`,
    `  adminEmail: "ops@${slug}.org"`,
    '  rustLog: "info,medbrains=info,sqlx=warn"',
    "resources:",
    "  requests:",
    "    cpu: 500m",
    "    memory: 1Gi",
    "  limits:",
    `    cpu: ${cpuLimit}`,
    `    memory: ${memLimit}`,
    "autoscaling:",
    "  enabled: true",
    `  minReplicas: ${minReplicas}`,
    `  maxReplicas: ${maxReplicas}`,
    "  targetCPUUtilizationPercentage: 70",
  ];
  if (opts.includeStalwartMail) {
    lines.push(
      "# Opt-in Hardened Stalwart Mail: deploy deploy/mail/docker-compose.yml on a dedicated mail node (loopback/VPN admin API).",
    );
  }
  return `${lines.join("\n")}\n`;
}

/** Returns filename and content for the selected hospital deployment architecture kit. */
export function buildDeployKit(opts: DeployKitOptions): { filename: string; content: string } {
  return opts.mode === "scalable_cluster"
    ? { filename: "medbrains-helm-values.yaml", content: buildHelmValuesYaml(opts) }
    : { filename: "medbrains-standalone.env", content: buildStandaloneEnvFile(opts) };
}

/** Triggers a client-side file download safely without leaking object URLs. */
export function downloadTextFile(filename: string, content: string): boolean {
  if (typeof URL.createObjectURL !== "function") return false;
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return true;
}
