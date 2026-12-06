// The OPD visit's tabs: Consultation, Diagnosis, Prescription, Orders and
// More. A tab mounts the first time it is opened and then stays mounted, so
// switching tabs never shows a spinner and never drops what was being typed.

import { Box, Tabs, Text } from "@mantine/core";
import { useHotkeys } from "@mantine/hooks";
import { useId, useState } from "react";
import { PartErrorBoundary } from "@/components/PartErrorBoundary";
import { Tooltip } from "@/components/ui";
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
  /** A short count shown beside a tab ("2", "3 drugs"); absent while unknown or failed. */
  statuses?: Readonly<Record<string, string>>;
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

/**
 * Alt+1..5 opens the visit's tabs in order, from anywhere on the screen,
 * including while typing in a note. Matched on the physical key, so Option+1
 * on a Mac (which types "¡") works too.
 */
function useTabHotkeys(order: readonly string[], select: (value: string) => void) {
  useHotkeys(
    order.map((value, i) => [`alt+Digit${i + 1}`, () => select(value), { usePhysicalKeys: true }]),
    [],
    true,
  );
}

/** One top tab: its full-word label, its count when known, and its shortcut on hover. */
function TopTab(props: { value: string; label: string; status?: string; index: number }) {
  const statusId = useId();
  return (
    <Tooltip label={`Alt+${props.index + 1}`} openDelay={500}>
      <Tabs.Tab
        value={props.value}
        aria-keyshortcuts={`Alt+${props.index + 1}`}
        aria-describedby={props.status ? statusId : undefined}
      >
        {props.label}
        {props.status && (
          // Out of the tab's name (journeys and screen readers find "Diagnoses"),
          // read as its description instead.
          <Text span c="dimmed" size="sm" id={statusId} aria-hidden>
            {" · "}
            {props.status}
          </Text>
        )}
      </Tabs.Tab>
    </Tooltip>
  );
}

/** The visit's tab bar and the open tab's content, scrolling under a fixed header. */
export function VisitWorkspace(props: VisitWorkspaceProps) {
  const { onTabChange, primary, more, context } = props;
  const activeTab = shownSection(props.activeTab, primary, more);
  const opened = useOpenedSections(activeTab);
  const moreSection = useLastMoreSection(activeTab, more);
  /** Opens a top tab; More reopens the section last open under it. */
  const select = (value: string) => {
    const target = value === MORE_TAB ? moreSection : value;
    if (target) onTabChange(target);
  };
  const order = [...primary.map((tab) => tab.value), ...(more.length > 0 ? [MORE_TAB] : [])];
  useTabHotkeys(order, select);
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
      onChange={(value) => value && select(value)}
      keepMounted
      className={styles.workspace}
      classNames={{ list: styles.tabList, tab: styles.tab }}
    >
      <Tabs.List>
        {primary.map((tab, i) => (
          <TopTab key={tab.value} {...tab} status={props.statuses?.[tab.value]} index={i} />
        ))}
        {more.length > 0 && <TopTab value={MORE_TAB} label="More" index={primary.length} />}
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
