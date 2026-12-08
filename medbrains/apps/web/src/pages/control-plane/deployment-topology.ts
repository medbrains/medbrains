/** Two-option hospital deployment topology catalog: Standalone Single Server vs Scalable Cluster (CP-2d). */
import type { ControlPlaneIntakeFormValues } from "@medbrains/schemas";

export type DeploymentMode = "standalone" | "scalable_cluster";
export interface LaunchCommand {
  label: string;
  command: string;
  sourcePath: string;
}
export interface DeploymentModeSpec {
  id: DeploymentMode;
  title: string;
  subtitle: string;
  bestFor: string;
  highAvailability: boolean;
  highlights: readonly string[];
  commands: readonly LaunchCommand[];
}

export const DEPLOYMENT_MODES: readonly [DeploymentModeSpec, DeploymentModeSpec] = [
  {
    id: "standalone",
    title: "Standalone single server",
    subtitle: "One dedicated machine · zero cluster ops · air-gap ready",
    bestFor:
      "Clinics, nursing homes, single-campus hospitals (<100 beds), and sovereign LAN sites.",
    highAvailability: false,
    highlights: ["1 App Node", "Local PostgreSQL", "10-min spin-up", "Air-gap / LAN ready"],
    commands: [
      {
        label: "Bare-metal / VM appliance (Ubuntu + systemd)",
        command: "sudo bash deploy/standalone/install.sh",
        sourcePath: "deploy/standalone/install.sh",
      },
      {
        label: "Single-server Docker Compose + Caddy TLS",
        command: "docker compose -f deploy/onprem/docker-compose.yml up -d",
        sourcePath: "deploy/onprem/docker-compose.yml",
      },
    ],
  },
  {
    id: "scalable_cluster",
    title: "Scalable cluster (Kubernetes / Docker)",
    subtitle: "Multi-node auto-scaling · HA Postgres standby · zero-downtime upgrades",
    bestFor: "100+ bed hospitals, 24x7 emergency & ICU, multi-campus chains, and cloud silos.",
    highAvailability: true,
    highlights: ["2+ App Nodes (HPA)", "HA Postgres Standby", "Multi-AZ LB", "Rolling Upgrades"],
    commands: [
      {
        label: "Kubernetes / Helm (EKS · AKS · GKE · k3s)",
        command:
          "helm upgrade --install medbrains deploy/helm/medbrains-server -n medbrains --create-namespace",
        sourcePath: "deploy/helm/medbrains-server",
      },
      {
        label: "Multi-node Docker / k3s HA stack",
        command: "docker compose -f deploy/standalone/docker-compose.prod.yml up -d",
        sourcePath: "deploy/k3s-deploy-plan.md",
      },
    ],
  },
];

/** Recommends Standalone Single Server or Scalable Cluster from hospital scale and ER needs. */
export function recommendDeploymentMode(scale: {
  campuses: number;
  total_beds: number;
  has_24x7_emergency: boolean;
}): DeploymentMode {
  return scale.campuses > 1 || scale.total_beds >= 100 || scale.has_24x7_emergency
    ? "scalable_cluster"
    : "standalone";
}

/** Looks up the specification record for a selected deployment mode. */
export function getDeploymentModeSpec(mode: DeploymentMode): DeploymentModeSpec {
  return mode === "scalable_cluster" ? DEPLOYMENT_MODES[1] : DEPLOYMENT_MODES[0];
}

/** Keeps an already-compatible substrate or aligns it to the selected deployment architecture. */
export function alignSubstrateForMode(
  mode: DeploymentMode,
  current: ControlPlaneIntakeFormValues["substrate"],
): ControlPlaneIntakeFormValues["substrate"] {
  const isCloud = current === "cloud_aws" || current === "cloud_azure" || current === "cloud_gcp";
  if (mode === "standalone") return isCloud ? "bare_metal" : current;
  return isCloud || current === "on_prem_vm" ? current : "cloud_aws";
}
