/**
 * Materials Management — unified operations workspace.
 *
 * Stores, requisitions, procurement and the asset register were three
 * separate nav modules; a storekeeper or department lived across all of
 * them to do one logical job. This is the OPD-style two-pane cockpit that
 * brings them under one roof: a section rail on the left, the section's
 * content on the right. Phase 1 mounts the existing pages as sections
 * (reuse, no rewrite); later phases replace each with a purpose-built,
 * unified panel (one requisition inbox spanning stores + assets, a single
 * inventory view, merged analytics).
 */
import { Stack, Tabs, Text } from "@mantine/core";
import { useHasAnyPermission, useHasPermission } from "@medbrains/stores";
import { P } from "@medbrains/types";
import {
  IconArrowsExchange,
  IconBuildingWarehouse,
  IconChartBar,
  IconClipboardList,
  IconInbox,
  IconPackages,
  IconShoppingCart,
} from "@tabler/icons-react";
import type { ReactNode } from "react";
import { useSearchParams } from "react-router";
import { AnalyticsView } from "@/components/Materials/AnalyticsView";
import { InventoryView } from "@/components/Materials/InventoryView";
import { RequisitionsInbox } from "@/components/Materials/RequisitionsInbox";
import { PageHeader } from "@/components/PageHeader";
import { type RailItem, WorkspaceRail } from "@/components/WorkspaceRail";
import { useRequirePermission } from "@/hooks/useRequirePermission";
import { AssetsPage } from "./assets";
import { IndentPage } from "./indent";
import { ProcurementPage } from "./procurement";

interface Section extends RailItem {
  content: ReactNode;
}

/** Synchronize the active Materials workspace section with the `?s=` query parameter. */
export function useMaterialsSection(validValues: string[]) {
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get("s") ?? searchParams.get("section");
  const active =
    (requested && validValues.includes(requested) ? requested : null) ?? validValues[0] ?? null;
  /** Update the URL `?s=` query parameter when the user switches sections. */
  const setActive = (next: string | null) => {
    if (!next) return;
    setSearchParams(
      (prev) => {
        const copy = new URLSearchParams(prev);
        copy.delete("section");
        copy.set("s", next);
        return copy;
      },
      { replace: true },
    );
  };
  return [active, setActive] as const;
}

export function MaterialsPage() {
  // The page had no gate of its own — every section checked its own read,
  // so a user with none of them landed on an empty shell. Any one of the
  // reads the sections need is enough to be here; none of them is not.
  useRequirePermission([
    P.INDENT.LIST,
    P.ASSETS.LIST,
    P.PROCUREMENT.PO_LIST,
    P.PROCUREMENT.VENDORS_LIST,
    P.PROCUREMENT.GRN_LIST,
  ]);
  const canRequisitions = useHasPermission(P.INDENT.LIST);
  const canAssets = useHasPermission(P.ASSETS.LIST);
  const canProcurement = useHasAnyPermission([
    P.PROCUREMENT.PO_LIST,
    P.PROCUREMENT.VENDORS_LIST,
    P.PROCUREMENT.GRN_LIST,
  ]);

  const sectionDefs: Array<Section | false> = [
    (canRequisitions || canAssets) && {
      value: "inbox",
      label: "Requisitions",
      icon: <IconInbox size={16} />,
      content: <RequisitionsInbox />,
    },
    (canRequisitions || canAssets) && {
      value: "inventory",
      label: "Inventory",
      icon: <IconPackages size={16} />,
      content: <InventoryView />,
    },
    canRequisitions && {
      value: "requisitions",
      label: "Stores & Indents",
      icon: <IconClipboardList size={16} />,
      content: <IndentPage />,
    },
    canAssets && {
      value: "assets",
      label: "Assets & Movement",
      icon: <IconArrowsExchange size={16} />,
      content: <AssetsPage />,
    },
    canProcurement && {
      value: "procurement",
      label: "Procurement",
      icon: <IconShoppingCart size={16} />,
      content: <ProcurementPage />,
    },
    (canRequisitions || canAssets) && {
      value: "analytics",
      label: "Analytics",
      icon: <IconChartBar size={16} />,
      content: <AnalyticsView />,
    },
  ];
  const sections: Section[] = sectionDefs.filter((s): s is Section => s !== false);

  const [active, setActive] = useMaterialsSection(sections.map((s) => s.value));

  if (sections.length === 0) {
    return (
      <Stack>
        <PageHeader
          title="Materials Management"
          icon={<IconBuildingWarehouse size={20} stroke={1.5} />}
        />
        <Text size="sm" c="dimmed">
          You don't have access to any materials sections.
        </Text>
      </Stack>
    );
  }

  return (
    <WorkspaceRail
      groups={[{ label: "Materials", items: sections.map(({ content: _c, ...item }) => item) }]}
      active={active}
      onChange={setActive}
    >
      {sections.map((s) => (
        <Tabs.Panel key={s.value} value={s.value}>
          {s.content}
        </Tabs.Panel>
      ))}
    </WorkspaceRail>
  );
}
