import { Box, Group, Text, UnstyledButton } from "@mantine/core";
import { IconChevronRight, IconPlus } from "@tabler/icons-react";
import { useNavigate } from "react-router";
import { Button, OverflowTabBar, type OverflowTabItem } from "@/components/ui";
import styles from "@/components/ui/workbench-strip.module.scss";

interface EmergencyCommandRailProps {
  activeTab: string;
  onSelectTab: (tab: string) => void;
  tabs: readonly OverflowTabItem[];
  canCreateVisit: boolean;
}

const ER_FLOW_STEPS = [
  { num: 1, tab: "visits", label: "Arrival & Register" },
  { num: 2, tab: "triage", label: "Triage & ESI" },
  { num: 3, tab: "bays", label: "ER Bays" },
  { num: 4, tab: "resuscitation", label: "Resuscitation" },
  { num: 5, tab: "codes", label: "Code Activations" },
] as const;

/**
 * Stitch-designed Emergency Department header: single-line OverflowTabBar +
 * workflow command rail strictly filtered to permitted ER tabs, with direct
 * New ER Visit action gated on `canCreateVisit`.
 */
export function EmergencyCommandRail({
  activeTab,
  onSelectTab,
  tabs,
  canCreateVisit,
}: EmergencyCommandRailProps) {
  const navigate = useNavigate();
  const visibleValues = new Set(tabs.map((t) => t.value));
  const steps = ER_FLOW_STEPS.filter((s) => visibleValues.has(s.tab));

  return (
    <>
      <OverflowTabBar mb="sm" activeTab={activeTab} onSelectTab={onSelectTab} items={tabs} />
      {(steps.length > 0 || canCreateVisit) && (
        <Box className={styles.rail} aria-label="Emergency workflow">
          <Box className={styles.stepGroup}>
            {steps.map((step, idx) => {
              const active = activeTab === step.tab;
              return (
                <Group key={step.tab} gap={6} wrap="nowrap">
                  {idx > 0 && <IconChevronRight size={16} aria-hidden />}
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
          <Group gap="xs" wrap="nowrap">
            {canCreateVisit && (
              <Button
                tone="danger"
                size="xs"
                leftSection={<IconPlus size={16} />}
                onClick={() => navigate("/emergency/visits/new")}
              >
                New ER Visit
              </Button>
            )}
            <Group gap={6} wrap="nowrap">
              <Box component="span" className={styles.liveDot} aria-hidden />
              <Text size="xs" c="dimmed" ff="monospace">
                ER · 24×7 LIVE
              </Text>
            </Group>
          </Group>
        </Box>
      )}
    </>
  );
}
