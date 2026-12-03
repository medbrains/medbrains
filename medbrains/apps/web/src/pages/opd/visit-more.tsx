// The More tab: every section the old left rail had, in its groups and with
// its icons, as a side list on large screens and a stacked list on tablets.

import { Box, Tabs, Text } from "@mantine/core";
import type { ReactNode } from "react";
import styles from "../opd-encounter.module.scss";
import { ASSESSMENT, groupMoreSections, type MoreSection } from "./visit-tabs";

interface VisitMoreProps {
  sections: readonly MoreSection[];
  /** The section open under More. */
  active: string;
  onOpen: (value: string) => void;
  /** A section's panel, mounted the way the workspace mounts every tab. */
  panel: (section: MoreSection) => ReactNode;
}

/**
 * The grouped list (Workup, Assessment & orders, Records, Admin & other) and
 * the open section beside it. The open item is bold with a bar, not colour
 * alone; arrow keys move within a group, Tab moves between groups.
 */
export function VisitMore({ sections, active, onOpen, panel }: VisitMoreProps) {
  return (
    <Tabs
      value={active}
      onChange={(value) => value && onOpen(value)}
      keepMounted
      orientation="vertical"
      variant="pills"
      classNames={{ root: styles.more, tab: styles.moreTab, tabLabel: styles.moreTabLabel }}
    >
      <Box component="nav" aria-label="More sections" className={styles.moreNav}>
        {groupMoreSections(sections).map((group) => (
          <Box key={group.label} className={styles.moreGroup}>
            <Text size="xs" fw={600} c="dimmed" tt="uppercase">
              {group.label}
            </Text>
            <Tabs.List aria-label={group.label} className={styles.moreList}>
              {group.items.map((section) => (
                <Tabs.Tab
                  key={section.value}
                  value={section.value}
                  leftSection={<section.icon size={16} aria-hidden />}
                >
                  {section.label}
                </Tabs.Tab>
              ))}
            </Tabs.List>
            {group.label === ASSESSMENT && (
              <Text size="xs" c="dimmed">
                Lab and imaging orders are on the Orders tab.
              </Text>
            )}
          </Box>
        ))}
      </Box>
      <Box className={styles.moreContent}>{sections.map(panel)}</Box>
    </Tabs>
  );
}
