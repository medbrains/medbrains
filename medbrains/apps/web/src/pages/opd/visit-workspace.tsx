// The OPD visit's tabs: Consultation, Diagnosis, Prescription, Orders and
// More. A tab mounts the first time it is opened and then stays mounted, so
// switching tabs never shows a spinner and never drops what was being typed.

import { Box, Tabs } from "@mantine/core";
import { useState } from "react";
import { PartErrorBoundary } from "@/components/PartErrorBoundary";
import styles from "../opd-encounter.module.scss";
import { type VisitTabContext, VisitTabPanel } from "./visit-tab-panels";
import { MORE_TAB, topTabFor, type VisitTab } from "./visit-tabs";

interface VisitWorkspaceProps {
  /** The open section's hash value: a primary tab, or a section under More. */
  activeTab: string;
  onTabChange: (value: string) => void;
  primary: readonly VisitTab[];
  more: readonly VisitTab[];
  context: VisitTabContext;
}

/**
 * The sections opened so far in this visit, growing as each is opened. Set
 * during render (React's "store information from previous renders" pattern),
 * not in an effect, so a section mounts in the same render that opens it.
 */
function useOpenedSections(activeTab: string) {
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set([activeTab]));
  if (!opened.has(activeTab)) setOpened(new Set(opened).add(activeTab));
  return opened;
}

/** The section More reopens: the last one opened under it, else its first. */
function useLastMoreSection(activeTab: string, more: readonly VisitTab[]) {
  const [last, setLast] = useState<string | undefined>(undefined);
  const isMore = more.some((tab) => tab.value === activeTab);
  if (isMore && last !== activeTab) setLast(activeTab);
  return (isMore ? activeTab : last) ?? more[0]?.value;
}

/** The section to show: the requested one if this user sees it, else the first they do. */
function shownSection(requested: string, primary: readonly VisitTab[], more: readonly VisitTab[]) {
  const all = [...primary, ...more];
  return all.some((tab) => tab.value === requested) ? requested : (all[0]?.value ?? requested);
}

/** The visit's tab bar and the open tab's content, scrolling under a fixed header. */
export function VisitWorkspace(props: VisitWorkspaceProps) {
  const { onTabChange, primary, more, context } = props;
  const activeTab = shownSection(props.activeTab, primary, more);
  const opened = useOpenedSections(activeTab);
  const moreSection = useLastMoreSection(activeTab, more);
  // A tab that crashes says so in its own place; the header, the strip and the
  // other tabs (and what is typed in them) stay.
  const panel = (tab: VisitTab) => (
    <Tabs.Panel key={tab.value} value={tab.value}>
      {opened.has(tab.value) && (
        <PartErrorBoundary label={tab.label}>
          <VisitTabPanel value={tab.value} context={context} />
        </PartErrorBoundary>
      )}
    </Tabs.Panel>
  );
  return (
    <Tabs
      value={topTabFor(activeTab)}
      onChange={(value) => {
        if (!value) return;
        const target = value === MORE_TAB ? moreSection : value;
        if (target) onTabChange(target);
      }}
      keepMounted
      className={styles.workspace}
      classNames={{ list: styles.tabList, tab: styles.tab }}
    >
      <Tabs.List>
        {primary.map((tab) => (
          <Tabs.Tab key={tab.value} value={tab.value}>
            {tab.label}
          </Tabs.Tab>
        ))}
        {more.length > 0 && <Tabs.Tab value={MORE_TAB}>More</Tabs.Tab>}
      </Tabs.List>
      <Box className={styles.panels}>
        {primary.map(panel)}
        {more.length > 0 && moreSection && (
          <Tabs.Panel value={MORE_TAB}>
            <Tabs
              value={moreSection}
              onChange={(value) => value && onTabChange(value)}
              keepMounted
              variant="pills"
              classNames={{ list: styles.moreList }}
            >
              <Tabs.List aria-label="More sections">
                {more.map((tab) => (
                  <Tabs.Tab key={tab.value} value={tab.value}>
                    {tab.label}
                  </Tabs.Tab>
                ))}
              </Tabs.List>
              {more.map(panel)}
            </Tabs>
          </Tabs.Panel>
        )}
      </Box>
    </Tabs>
  );
}
