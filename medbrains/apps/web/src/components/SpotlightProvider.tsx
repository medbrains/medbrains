import { Box, Group, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import {
  SpotlightAction,
  SpotlightActionsGroup,
  SpotlightActionsList,
  SpotlightEmpty,
  SpotlightFooter,
  SpotlightRoot,
  SpotlightSearch,
} from "@mantine/spotlight";
import { useModuleStore, usePermissionStore } from "@medbrains/stores";
import {
  IconBox,
  IconCornerDownLeft,
  IconFileInvoice,
  IconReportMedical,
  IconSearch,
  IconUserPlus,
} from "@tabler/icons-react";
import { type ReactNode, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { useAiAssistantStore } from "@/components/ai/assistant-store";
import { useAddProductStore } from "@/components/Materials/add-product-store";
import { AiOrb } from "@/components/ui";
import { ShortcutLegendModal } from "@/components/ui/ShortcutLegendModal";
import { NAV_GROUPS, type NavItemConfig, resolveIcon } from "@/config/navigation";
import { useAiEnabled } from "@/hooks/useAiEnabled";
import { useNavChords } from "@/hooks/useNavChords";
import styles from "./SpotlightProvider.module.scss";

export interface SpotlightEntry {
  id: string;
  label: string;
  description: string;
  path: string;
  icon: ReactNode;
  group: string;
  requiredPermission?: string;
  requiredPermissions?: readonly string[];
  /** The app brick the entry belongs to; hidden while the hospital has that app off. */
  moduleCode?: string;
  keywords?: string[];
}

/** Descriptions for nav entries derived from config — keyed by path. */
const NAV_DESCRIPTIONS: Record<string, string> = {
  "/dashboard": "Overview & analytics",
  "/patients": "Patient registry",
  "/opd": "Outpatient department",
  "/lab": "Laboratory orders & results",
  "/pharmacy": "Prescriptions & dispensing",
  "/ipd": "Inpatient department",
  "/billing": "Invoices & payments",
  "/indent": "Inventory & procurement",
  "/admin/users": "Manage system users",
  "/admin/roles": "Manage roles",
  "/admin/settings": "System configuration",
  "/admin/integration-hub": "Pipelines, sidecars, and execution history",
  "/admin/forms": "Build and publish the hospital's own forms",
  "/admin/webhooks": "Send events to partner systems, signed and retried",
};

/** Search's screen entries, one per path: an app's admin screen is in its app and Administration. */
function buildNavEntries(t: (key: string) => string): SpotlightEntry[] {
  const entries: SpotlightEntry[] = [];

  function walk(items: NavItemConfig[]) {
    for (const item of items) {
      // For parent items that only serve as group headers (have children), skip the parent itself
      if (item.children) {
        walk(item.children);
        continue;
      }

      entries.push({
        id: `nav-${item.path.replace(/\//g, "-")}`,
        label: t(item.i18nKey),
        description: NAV_DESCRIPTIONS[item.path] ?? "",
        path: item.path,
        icon: resolveIcon(item.icon, 18, 1.5),
        group: "Navigation",
        requiredPermission: item.requiredPermission,
        requiredPermissions: item.requiredPermissions,
        moduleCode: item.moduleCode,
      });
    }
  }

  for (const group of NAV_GROUPS) {
    walk(group.items);
  }

  return [...new Map(entries.map((entry) => [entry.path, entry])).values()];
}

/** Quick action entries (action-oriented, not nav duplication). */
/** Sentinel path handled specially in handleAction (opens the assistant). */
const ASK_AI_PATH = "ai:assistant";
/** Sentinel path handled in handleAction (opens the add-product quick-add modal). */
const ADD_PRODUCT_PATH = "product:add";

const QUICK_ACTIONS: SpotlightEntry[] = [
  {
    id: "action-ask-ai",
    label: "Ask MedBrains AI",
    description: "Open the MedBrains assistant",
    path: ASK_AI_PATH,
    icon: <AiOrb variant="halo" size={20} />,
    group: "Quick Actions",
    keywords: ["assistant", "chat", "ai", "help", "crab"],
  },
  {
    id: "action-new-patient",
    label: "Create New Patient",
    description: "Register a new patient",
    path: "/patients/register",
    icon: <IconUserPlus size={18} stroke={1.5} />,
    group: "Quick Actions",
    requiredPermission: "patients.create",
    moduleCode: "registration",
    keywords: ["register", "add"],
  },
  {
    id: "action-new-opd",
    label: "New OPD Visit",
    description: "Start an outpatient visit",
    path: "/opd/new",
    icon: <IconReportMedical size={18} stroke={1.5} />,
    group: "Quick Actions",
    requiredPermission: "opd.visit.create",
    moduleCode: "opd",
    keywords: ["visit", "consultation"],
  },
  {
    id: "action-new-invoice",
    label: "Create Invoice",
    description: "New billing invoice",
    path: "/billing",
    icon: <IconFileInvoice size={18} stroke={1.5} />,
    group: "Quick Actions",
    requiredPermission: "billing.invoices.create",
    moduleCode: "billing",
    keywords: ["bill", "charge"],
  },
  {
    id: "action-add-product",
    label: "Add Product",
    description: "Add a consumable or drug to the catalog",
    path: ADD_PRODUCT_PATH,
    icon: <IconBox size={18} stroke={1.5} />,
    group: "Quick Actions",
    requiredPermissions: ["indent.stock.manage", "pharmacy.stock.manage"],
    keywords: ["inventory", "consumable", "drug", "stock", "item", "catalog", "materials", "add"],
  },
];

/**
 * The entries a person may open: they hold the permission, and the app it belongs to is on for
 * their hospital. Search must never offer a screen the menu leaves out.
 */
export function visibleEntries(
  entries: readonly SpotlightEntry[],
  hasPermission: (code: string) => boolean,
  disabledModules: ReadonlySet<string>,
  aiEnabled = true,
): SpotlightEntry[] {
  return entries.filter(
    (e) =>
      (aiEnabled || e.path !== ASK_AI_PATH) &&
      (!e.requiredPermission || hasPermission(e.requiredPermission)) &&
      (!e.requiredPermissions || e.requiredPermissions.some(hasPermission)) &&
      !(e.moduleCode && disabledModules.has(e.moduleCode)),
  );
}

function filterActions(query: string, entries: SpotlightEntry[]): SpotlightEntry[] {
  const q = query.toLowerCase().trim();
  if (!q) return entries;
  return entries.filter(
    (e) =>
      e.label.toLowerCase().includes(q) ||
      e.description.toLowerCase().includes(q) ||
      Boolean(e.keywords?.some((k) => k.toLowerCase().includes(q))),
  );
}

export function SpotlightProvider() {
  const navigate = useNavigate();
  const openAssistant = useAiAssistantStore((s) => s.open);
  const openAddProduct = useAddProductStore((s) => s.open);
  const { enabled: aiEnabled } = useAiEnabled();
  const hasPermission = usePermissionStore((s) => s.hasPermission);
  const disabledModules = useModuleStore((s) => s.disabledModules);
  const [query, setQuery] = useState("");
  const [legendOpen, legend] = useDisclosure(false);
  const { t } = useTranslation("nav");
  useNavChords({
    onNavigate: (p) => void navigate(p),
    onOpenLegend: legend.open,
    enabled: !legendOpen,
  });
  const allEntries = useMemo(() => [...buildNavEntries(t), ...QUICK_ACTIONS], [t]);
  const permittedEntries = useMemo(
    () => visibleEntries(allEntries, hasPermission, disabledModules, aiEnabled),
    [allEntries, hasPermission, disabledModules, aiEnabled],
  );
  const filtered = useMemo(() => filterActions(query, permittedEntries), [query, permittedEntries]);
  // Group filtered entries
  const grouped = useMemo(() => {
    const map = new Map<string, SpotlightEntry[]>();
    for (const entry of filtered) {
      const group = map.get(entry.group) ?? [];
      group.push(entry);
      map.set(entry.group, group);
    }
    return map;
  }, [filtered]);

  const handleAction = (path: string) => {
    if (path === ASK_AI_PATH) return openAssistant();
    if (path === ADD_PRODUCT_PATH) return openAddProduct();
    void navigate(path);
  };

  return [
    <SpotlightRoot
      key="spotlight"
      shortcut={["mod+K", "mod+k"]}
      query={query}
      onQueryChange={setQuery}
      clearQueryOnClose
      scrollable
      maxHeight={420}
      size={560}
      classNames={{ content: styles.content, overlay: styles.overlay, inner: styles.inner }}
    >
      <SpotlightSearch
        placeholder="Search pages, actions..."
        leftSection={<IconSearch size={18} stroke={1.5} />}
        className={styles.search}
      />

      <SpotlightActionsList>
        {filtered.length === 0 ? (
          <SpotlightEmpty className={styles.empty}>
            No results for &ldquo;{query}&rdquo;
          </SpotlightEmpty>
        ) : (
          [...grouped.entries()].map(([group, entries]) => (
            <SpotlightActionsGroup key={group} label={group} className={styles.actionsGroup}>
              {entries.map((entry) => (
                <SpotlightAction
                  key={entry.id}
                  className={styles.action}
                  onClick={() => handleAction(entry.path)}
                >
                  <Group gap="md" wrap="nowrap" align="center">
                    <Box className={styles.actionIcon}>{entry.icon}</Box>
                    <div>
                      <Text className={styles.actionLabel}>{entry.label}</Text>
                      <Text className={styles.actionDescription}>{entry.description}</Text>
                    </div>
                  </Group>
                </SpotlightAction>
              ))}
            </SpotlightActionsGroup>
          ))
        )}
      </SpotlightActionsList>

      <SpotlightKeyHints />
    </SpotlightRoot>,
    <ShortcutLegendModal key="shortcuts" opened={legendOpen} onClose={legend.close} />,
  ];
}

/** Keyboard shortcut legend rendered at the bottom of the command spotlight. */
function SpotlightKeyHints() {
  const hints = [
    [<IconCornerDownLeft key="r" size={10} />, "select"],
    ["↑↓", "navigate"],
    ["esc", "close"],
  ] as const;
  return (
    <SpotlightFooter className={styles.footer}>
      <Group gap="lg">
        {hints.map(([key, label]) => (
          <span key={label} className={styles.footerHint}>
            <span className={styles.footerKbd}>{key}</span>
            <Text size="xs" c="dimmed">
              {label}
            </Text>
          </span>
        ))}
      </Group>
    </SpotlightFooter>
  );
}
