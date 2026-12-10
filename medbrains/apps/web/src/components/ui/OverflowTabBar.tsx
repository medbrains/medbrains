import { Box, Group, Menu, Tabs } from "@mantine/core";
import { IconChevronDown } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "./Badge";
import { Button } from "./Button";
import styles from "./OverflowTabBar.module.scss";

export interface OverflowTabItem {
  value: string;
  label: string;
  icon?: ReactNode;
  /** Optional section heading shown when this item folds into the More menu. */
  group?: string;
  /** Optional count or custom badge node shown beside the tab label. */
  badge?: ReactNode;
}

export interface OverflowTabBarProps {
  /** Ordered list of visible/allowed tabs for the current user. */
  items: readonly OverflowTabItem[];
  /** Currently active tab value. */
  activeTab: string;
  /** Called when selecting an item from the overflow More menu. */
  onSelectTab: (value: string) => void;
  /** Average slot width in px used to fit items without horizontal scrolling. */
  slotWidthPx?: number;
  /** Minimum tabs kept visible before folding into More. */
  minVisible?: number;
  /** Optional horizontal padding around the bar. */
  px?: number | string;
  /** Optional bottom margin on the bar. */
  mb?: number | string;
  /** Optional className on the outer bar container. */
  className?: string;
}

const DEFAULT_SLOT_PX = 136;
const MORE_TRIGGER_PX = 148;

/** Computes how many tabs fit on one horizontal line without scrolling. */
function computeVisibleCount(
  containerWidth: number,
  total: number,
  slotWidth: number,
  minVisible: number,
): number {
  if (total <= minVisible) return total;
  if (containerWidth <= 0) return Math.min(total, 6);
  const allFit = Math.floor(containerWidth / slotWidth);
  if (allFit >= total) return total;
  const withMore = Math.floor((containerWidth - MORE_TRIGGER_PX) / slotWidth);
  return Math.max(minVisible, Math.min(total, withMore));
}

/** Renders a scalar badge inside `<Badge>` or passes through a custom badge element. */
function renderTabBadge(badge: ReactNode): ReactNode {
  if (badge === undefined || badge === 0 || badge === null) return undefined;
  return typeof badge === "string" || typeof badge === "number" ? (
    <Badge tone="success" size="xs">
      {badge}
    </Badge>
  ) : (
    badge
  );
}

/**
 * Single-line horizontal Mantine Tabs.List with zero horizontal scroll: any tabs
 * that exceed the available width automatically fold cleanly into a `More (N)`
 * menu, keeping the active overflow tab highlighted on the trigger.
 */
export function OverflowTabBar({
  items,
  activeTab,
  onSelectTab,
  slotWidthPx = DEFAULT_SLOT_PX,
  minVisible = 3,
  px,
  mb,
  className,
}: OverflowTabBarProps) {
  const barRef = useRef<HTMLDivElement | null>(null);
  const [maxVisible, setMaxVisible] = useState(() => Math.min(items.length, 6));

  useEffect(() => {
    const el = barRef.current;
    if (!el || typeof ResizeObserver === "undefined") {
      setMaxVisible(items.length);
      return;
    }
    /** Recomputes how many tabs fit without horizontal scrolling on resize. */
    const sync = () =>
      setMaxVisible(computeVisibleCount(el.clientWidth, items.length, slotWidthPx, minVisible));
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, [items.length, slotWidthPx, minVisible]);

  const visible = items.slice(0, maxVisible);
  const overflow = items.slice(maxVisible);
  const activeOverflow = overflow.find((item) => item.value === activeTab) ?? null;

  const groupedOverflow = useMemo(() => {
    const map = new Map<string, OverflowTabItem[]>();
    for (const item of overflow) {
      const key = item.group ?? "";
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }
    return [...map.entries()];
  }, [overflow]);

  return (
    <Box
      ref={barRef}
      px={px}
      mb={mb}
      className={className ? `${styles.bar} ${className}` : styles.bar}
    >
      <Tabs.List className={styles.list}>
        {visible.map((item) => (
          <Tabs.Tab
            key={item.value}
            value={item.value}
            leftSection={item.icon}
            className={styles.tab}
            rightSection={renderTabBadge(item.badge)}
          >
            {item.label}
          </Tabs.Tab>
        ))}
      </Tabs.List>
      {overflow.length > 0 && (
        <Group className={styles.moreWrap} gap={0}>
          <Menu position="bottom-end" withinPortal>
            <Menu.Target>
              <Button
                tone={activeOverflow ? "secondary" : "ghost"}
                size="xs"
                rightSection={<IconChevronDown size={14} aria-hidden />}
                className={activeOverflow ? styles.moreActive : undefined}
              >
                {activeOverflow ? activeOverflow.label : `More (${overflow.length})`}
              </Button>
            </Menu.Target>
            <Menu.Dropdown className={styles.moreDropdown}>
              {groupedOverflow.map(([group, groupItems], idx) => (
                <Fragment key={group || `g-${idx}`}>
                  {idx > 0 && <Menu.Divider />}
                  {group && <Menu.Label>{group}</Menu.Label>}
                  {groupItems.map((item) => (
                    <Menu.Item
                      key={item.value}
                      leftSection={item.icon}
                      fw={item.value === activeTab ? 700 : undefined}
                      onClick={() => onSelectTab(item.value)}
                    >
                      {item.label}
                    </Menu.Item>
                  ))}
                </Fragment>
              ))}
            </Menu.Dropdown>
          </Menu>
        </Group>
      )}
    </Box>
  );
}
