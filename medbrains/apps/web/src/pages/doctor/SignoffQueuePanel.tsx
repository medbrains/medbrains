import { Box, Tabs, Text } from "@mantine/core";
import type { PendingSignoffEntry } from "@medbrains/types";
import { IconAlertTriangle, IconSearch, IconVolume } from "@tabler/icons-react";
import { useMemo } from "react";
import { CriticalValueInbox } from "@/components/Doctor/CriticalValueInbox";
import { VerbalOrderRegister } from "@/components/Doctor/VerbalOrderRegister";
import { QueryError } from "@/components/QueryError";
import { Badge, Button, Input, OverflowTabBar, type OverflowTabItem } from "@/components/ui";
import type { SignableTypes } from "@/hooks/useSignableTypes";
import { isSignoffOverdue, SignoffCard } from "./SignoffCard";
import { signoffLabel } from "./signoff-action";
import styles from "./signoffs.module.scss";

/** Builds the single-line OverflowTabBar tabs for all sign-off categories. */
export function buildSignoffTabs(
  grouped: Record<string, PendingSignoffEntry[]>,
  total: number,
  hasError: boolean,
  types: SignableTypes | undefined,
  canSeeCriticalValues: boolean,
  canViewRegister: boolean,
): OverflowTabItem[] {
  const tabs: OverflowTabItem[] = [
    { value: "all", label: hasError ? "All —" : "All", badge: hasError ? undefined : total },
    ...Object.entries(grouped).map(([type, list]) => ({
      value: type,
      label: signoffLabel(type, types),
      badge: list.length,
      group: "Record types",
    })),
  ];
  if (canSeeCriticalValues) {
    tabs.push({
      value: "critical-values",
      label: "Critical values",
      icon: <IconAlertTriangle size={14} stroke={1.5} />,
      group: "Safety registers",
    });
  }
  if (canViewRegister) {
    tabs.push({
      value: "verbal-register",
      label: "Verbal Order Register",
      icon: <IconVolume size={14} stroke={1.5} />,
      group: "Safety registers",
    });
  }
  return tabs;
}

/** Tabbed Carbon queue shell with single-line OverflowTabBar and filterable sign-off lists. */
export function SignoffTabsWorkspace({
  items,
  grouped,
  tabs,
  activeTab,
  onSelectTab,
  search,
  overdueOnly,
  onSearch,
  onToggleOverdue,
  types,
  onSign,
  loading,
  error,
  onRetry,
  canSeeCriticalValues,
  canViewRegister,
  currentUserId,
}: {
  items: PendingSignoffEntry[];
  grouped: Record<string, PendingSignoffEntry[]>;
  tabs: OverflowTabItem[];
  activeTab: string;
  onSelectTab: (tab: string) => void;
  search: string;
  overdueOnly: boolean;
  onSearch: (val: string) => void;
  onToggleOverdue: () => void;
  types: SignableTypes | undefined;
  onSign: (item: PendingSignoffEntry) => void;
  loading: boolean;
  error?: unknown;
  onRetry: () => void;
  canSeeCriticalValues: boolean;
  canViewRegister: boolean;
  currentUserId: string;
}) {
  return (
    <Box className={styles.workspaceShell}>
      <Tabs value={activeTab} onChange={(v) => onSelectTab(v ?? "all")}>
        <OverflowTabBar items={tabs} activeTab={activeTab} onSelectTab={onSelectTab} px="md" />
        <Tabs.Panel value="all">
          <FilterableSignoffList
            items={items}
            search={search}
            overdueOnly={overdueOnly}
            onSearch={onSearch}
            onToggleOverdue={onToggleOverdue}
            types={types}
            onSign={onSign}
            loading={loading}
            error={error}
            onRetry={onRetry}
          />
        </Tabs.Panel>
        {Object.entries(grouped).map(([type, list]) => (
          <Tabs.Panel key={type} value={type}>
            <FilterableSignoffList
              items={list}
              search={search}
              overdueOnly={overdueOnly}
              onSearch={onSearch}
              onToggleOverdue={onToggleOverdue}
              types={types}
              onSign={onSign}
              loading={loading}
            />
          </Tabs.Panel>
        ))}
        {canSeeCriticalValues && (
          <Tabs.Panel value="critical-values" p="md">
            <CriticalValueInbox doctorId={currentUserId} />
          </Tabs.Panel>
        )}
        {canViewRegister && (
          <Tabs.Panel value="verbal-register" p="md">
            <VerbalOrderRegister />
          </Tabs.Panel>
        )}
      </Tabs>
    </Box>
  );
}

/** Filters sign-off items by search query and overdue-only toggle, then renders the queue. */
function FilterableSignoffList({
  items,
  search,
  overdueOnly,
  onSearch,
  onToggleOverdue,
  types,
  onSign,
  loading,
  error,
  onRetry,
}: {
  items: PendingSignoffEntry[];
  search: string;
  overdueOnly: boolean;
  onSearch: (val: string) => void;
  onToggleOverdue: () => void;
  types: SignableTypes | undefined;
  onSign: (item: PendingSignoffEntry) => void;
  loading: boolean;
  error?: unknown;
  onRetry?: () => void;
}) {
  const q = search.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      items.filter((it) => {
        if (overdueOnly && !isSignoffOverdue(it)) return false;
        if (!q) return true;
        return [it.patient_name, it.uhid, it.summary, it.context, it.record_type]
          .filter(Boolean)
          .some((s) => String(s).toLowerCase().includes(q));
      }),
    [items, q, overdueOnly],
  );

  if (loading) {
    return (
      <Text size="sm" c="dimmed" p="md">
        Loading…
      </Text>
    );
  }
  if (error) {
    return (
      <Box p="md">
        <QueryError error={error} onRetry={onRetry} title="The sign-off list didn't load" />
      </Box>
    );
  }
  if (items.length === 0) {
    return (
      <Text size="sm" c="dimmed" ta="center" py="xl">
        Nothing pending. All caught up.
      </Text>
    );
  }

  return (
    <Box>
      <Box className={styles.filterBar}>
        <Box className={styles.searchWrap}>
          <Input
            size="xs"
            leftSection={<IconSearch size={14} />}
            aria-label="Filter sign-offs"
            placeholder="Search patient name, UHID, or summary..."
            value={search}
            onChange={(e) => onSearch(e.currentTarget.value)}
          />
        </Box>
        <Button size="xs" tone={overdueOnly ? "danger" : "secondary"} onClick={onToggleOverdue}>
          Overdue only
        </Button>
        <Badge size="xs" tone="neutral">
          {`Showing ${filtered.length} of ${items.length}`}
        </Badge>
      </Box>
      {filtered.length === 0 ? (
        <Text size="sm" c="dimmed" ta="center" py="lg">
          No sign-offs match the current filter.
        </Text>
      ) : (
        filtered.map((item) => (
          <SignoffCard key={item.record_id} item={item} types={types} onSign={onSign} />
        ))
      )}
    </Box>
  );
}
