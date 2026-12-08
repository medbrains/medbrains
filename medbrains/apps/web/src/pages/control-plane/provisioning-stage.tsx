/** Google-Workspace-style horizontal commissioning stage showing live phase progress (CP-1d). */
import { Box, Stack, Text, Title } from "@mantine/core";
import type { GoLiveReadiness, SopChecklist } from "@medbrains/api/modules/control-plane";
import {
  IconCheck,
  IconChecklist,
  IconCpu,
  IconDatabase,
  IconKey,
  IconRocket,
  IconShieldCheck,
} from "@tabler/icons-react";
import { Badge, Card } from "@/components/ui";
import styles from "./provisioning-stage.module.scss";

interface StageNode {
  phase: string;
  label: string;
  state: "done" | "active" | "pending";
}

const PHASE_LABELS: Record<string, string> = {
  infrastructure: "Core OS",
  identity_access: "IAM & Roles",
  clinical_config: "Clinical Bricks",
  compliance_safety: "Safety & Law",
  data_migration: "Data & Backup",
  go_live_drill: "Go-Live Ready",
};

/** Returns a Carbon-sized Tabler icon for a commissioning phase. */
function PhaseIcon({ phase }: { phase: string }) {
  if (phase === "infrastructure") return <IconCpu size={20} />;
  if (phase === "identity_access") return <IconKey size={20} />;
  if (phase === "compliance_safety") return <IconShieldCheck size={20} />;
  if (phase === "data_migration") return <IconDatabase size={20} />;
  if (phase === "go_live_drill") return <IconRocket size={20} />;
  return <IconChecklist size={20} />;
}

/** Derives ordered visual phase nodes from the verifiable SOP DAG and actionable step set. */
function buildStageNodes(checklist: SopChecklist, readiness: GoLiveReadiness): StageNode[] {
  const actionable = new Set(readiness.next_actionable_ids);
  const grouped = new Map<string, { allDone: boolean; hasActive: boolean }>();
  for (const step of checklist.steps) {
    const done = step.status.state === "verified" || step.status.state === "waived";
    const cur = grouped.get(step.phase) ?? { allDone: true, hasActive: false };
    cur.allDone = cur.allDone && done;
    if (actionable.has(step.id)) cur.hasActive = true;
    grouped.set(step.phase, cur);
  }
  return Array.from(grouped.entries()).map(([phase, info]) => ({
    phase,
    label: PHASE_LABELS[phase] ?? phase.replaceAll("_", " "),
    state: info.allDone ? "done" : info.hasActive ? "active" : "pending",
  }));
}

interface ProvisioningStageProps {
  checklist: SopChecklist;
  readiness: GoLiveReadiness;
}

/** Renders the horizontal "Setting up <Facility>" brick/phase progress strip above the SOP table. */
export function ProvisioningStage({ checklist, readiness }: ProvisioningStageProps) {
  const nodes = buildStageNodes(checklist, readiness);
  return (
    <Card padding="md" withBorder data-testid="control-plane-setup-stage">
      <Box className={styles.stage}>
        <Stack gap={4} align="center">
          <Title order={3}>
            {readiness.ready_for_go_live
              ? `${checklist.facility_name} is ready for go-live`
              : `Setting up ${checklist.facility_name}`}
          </Title>
          <Badge tone={readiness.ready_for_go_live ? "success" : "info"}>
            {readiness.completed_steps} of {readiness.total_steps} milestones verified
          </Badge>
        </Stack>
        <Box className={styles.row} role="list" aria-label="Hospital commissioning progress">
          {nodes.map((node) => {
            const haloClass =
              node.state === "done"
                ? `${styles.halo} ${styles.haloDone}`
                : node.state === "active"
                  ? `${styles.halo} ${styles.haloActive}`
                  : `${styles.halo} ${styles.haloPending}`;
            return (
              <Box key={node.phase} className={styles.tile} role="listitem">
                <Box className={haloClass} aria-label={`${node.label}: ${node.state}`}>
                  <PhaseIcon phase={node.phase} />
                  {node.state === "done" && (
                    <Box className={styles.checkDot} aria-hidden="true">
                      <IconCheck size={16} />
                    </Box>
                  )}
                </Box>
                <Text size="xs" fw={node.state === "active" ? 600 : 500} ta="center">
                  {node.label}
                </Text>
              </Box>
            );
          })}
        </Box>
      </Box>
    </Card>
  );
}
