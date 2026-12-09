import { Box, Group, Text, UnstyledButton } from "@mantine/core";
import { IconChartBar, IconChevronRight } from "@tabler/icons-react";
import { OverflowTabBar } from "@/components/ui";
import styles from "@/components/ui/workbench-strip.module.scss";

interface OtWorkflowRailProps {
  selectedTab: string;
  onSelectTab: (tab: string) => void;
  visibleTabs: ReadonlyArray<{ value: string; label: string }>;
}

/**
 * Stitch-designed Operation Theatre header: single-line OverflowTabBar +
 * numbered surgical workflow rail strictly filtered to permitted OT tabs.
 */
export function OtWorkflowRail({ selectedTab, onSelectTab, visibleTabs }: OtWorkflowRailProps) {
  if (visibleTabs.length === 0) return null;
  const items = visibleTabs.map((tab) => ({
    value: tab.value,
    label: tab.label,
    icon: tab.value === "reports" ? <IconChartBar size={16} /> : undefined,
  }));

  return (
    <>
      <OverflowTabBar mb="sm" activeTab={selectedTab} onSelectTab={onSelectTab} items={items} />
      <Box className={styles.rail} aria-label="Operation theatre workflow">
        <Box className={styles.stepGroup}>
          {visibleTabs.map((tab, idx) => {
            const active = selectedTab === tab.value;
            return (
              <Group key={tab.value} gap={6} wrap="nowrap">
                {idx > 0 && <IconChevronRight size={13} aria-hidden />}
                <UnstyledButton
                  className={styles.stepButton}
                  data-active={active}
                  onClick={() => onSelectTab(tab.value)}
                >
                  <Box component="span" className={styles.stepNum} data-active={active}>
                    {idx + 1}
                  </Box>
                  <span>{tab.label}</span>
                </UnstyledButton>
              </Group>
            );
          })}
        </Box>
        <Group gap={6} wrap="nowrap">
          <Box component="span" className={styles.liveDot} aria-hidden />
          <Text size="xs" c="dimmed" ff="monospace">
            OT BOARD · LIVE
          </Text>
        </Group>
      </Box>
    </>
  );
}
