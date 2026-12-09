import { Box, Group, Text, UnstyledButton } from "@mantine/core";
import { IconAlertTriangle, IconChevronRight, IconShieldCheck } from "@tabler/icons-react";
import { Button } from "@/components/ui";
import styles from "@/components/ui/workbench-strip.module.scss";

interface PharmacyWorkflowRailProps {
  selectedTab: string;
  onSelectTab: (tab: string) => void;
  visibleTabs: ReadonlySet<string>;
  canViewSafetyChecks: boolean;
  onOpenInteractions: () => void;
  onOpenFormulary: () => void;
}

interface WorkflowStep {
  num: number;
  label: string;
  tab: string;
  activeTabs: readonly string[];
}

const PHARMACY_STEPS: readonly WorkflowStep[] = [
  { num: 1, label: "Select Rx", tab: "rx-queue", activeTabs: ["rx-queue"] },
  {
    num: 2,
    label: "Safety & FEFO Check",
    tab: "batches",
    activeTabs: ["batches", "stock", "catalog"],
  },
  { num: 3, label: "Dispense & Label", tab: "orders", activeTabs: ["orders"] },
  { num: 4, label: "Bill & Handover", tab: "pos", activeTabs: ["pos", "returns"] },
];

/**
 * Stitch-designed 4-step Pharmacy Dispense Workflow Rail (`1. Select Rx` ->
 * `2. Safety & FEFO Check` -> `3. Dispense & Label` -> `4. Bill & Handover`).
 * Only renders steps for tabs the signed-in user holds permissions to open.
 */
export function PharmacyWorkflowRail({
  selectedTab,
  onSelectTab,
  visibleTabs,
  canViewSafetyChecks,
  onOpenInteractions,
  onOpenFormulary,
}: PharmacyWorkflowRailProps) {
  const allowedSteps = PHARMACY_STEPS.filter((step) => visibleTabs.has(step.tab));
  if (allowedSteps.length === 0 && !canViewSafetyChecks) return null;

  return (
    <Box className={styles.rail} aria-label="Pharmacy dispensing workflow">
      <Box className={styles.stepGroup}>
        {allowedSteps.map((step, idx) => {
          const active = step.activeTabs.includes(selectedTab);
          return (
            <Group key={step.tab} gap={6} wrap="nowrap">
              {idx > 0 && <IconChevronRight size={13} aria-hidden />}
              <UnstyledButton
                className={styles.stepButton}
                data-active={active}
                onClick={() => onSelectTab(step.tab)}
              >
                <Box component="span" className={styles.stepNum} data-active={active}>
                  {step.num}
                </Box>
                <span>{step.label}</span>
              </UnstyledButton>
            </Group>
          );
        })}
      </Box>

      <Group gap="xs" wrap="wrap" align="center">
        {canViewSafetyChecks && (
          <>
            <Button
              size="xs"
              tone="secondary"
              leftSection={<IconAlertTriangle size={14} />}
              onClick={onOpenInteractions}
            >
              Drug Interactions
            </Button>
            <Button
              size="xs"
              tone="secondary"
              leftSection={<IconShieldCheck size={14} />}
              onClick={onOpenFormulary}
            >
              Formulary Check
            </Button>
          </>
        )}
        <Group gap={6} wrap="nowrap">
          <Box component="span" className={styles.liveDot} aria-hidden />
          <Text size="xs" c="dimmed" ff="monospace">
            FEFO · LIVE
          </Text>
        </Group>
      </Group>
    </Box>
  );
}
