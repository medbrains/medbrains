import { IconCashRegister, IconPackage, IconPrescription, IconReceipt } from "@tabler/icons-react";
import type { TFunction } from "i18next";
import type { OverflowTabItem } from "@/components/ui";

export interface PharmacyTabAccess {
  canOpenRxQueue: boolean;
  canPos: boolean;
  canOpenOrders: boolean;
  canViewDrugCatalog: boolean;
  canManageStock: boolean;
  canNdps: boolean;
  canStores: boolean;
  canViewAnalytics: boolean;
  canWorkReturns: boolean;
}

/** Builds the ordered, permission-gated Pharmacy workspace tab list for `<OverflowTabBar>`. */
export function buildPharmacyTabs(t: TFunction, access: PharmacyTabAccess): OverflowTabItem[] {
  const candidates: Array<[boolean, OverflowTabItem]> = [
    [
      access.canOpenRxQueue,
      {
        value: "rx-queue",
        label: t("rxQueue"),
        icon: <IconPrescription size={16} />,
        group: "Dispense",
      },
    ],
    [
      access.canPos,
      {
        value: "pos",
        label: t("posCounter"),
        icon: <IconCashRegister size={16} />,
        group: "Dispense",
      },
    ],
    [access.canOpenOrders, { value: "orders", label: t("orders"), group: "Dispense" }],
    [access.canViewDrugCatalog, { value: "catalog", label: t("drugCatalog"), group: "Inventory" }],
    [access.canManageStock, { value: "stock", label: t("stock"), group: "Inventory" }],
    [access.canNdps, { value: "ndps", label: t("ndpsRegister"), group: "Compliance" }],
    [access.canManageStock, { value: "batches", label: t("batch&Expiry"), group: "Inventory" }],
    [access.canStores, { value: "stores", label: t("stores&Transfers"), group: "Inventory" }],
    [
      access.canViewAnalytics,
      { value: "analytics", label: t("analytics&Reports"), group: "Reports" },
    ],
    [
      access.canWorkReturns,
      { value: "returns", label: "Returns", icon: <IconReceipt size={16} />, group: "Dispense" },
    ],
    [
      access.canStores,
      {
        value: "store-requests",
        label: "Store Requests",
        icon: <IconPackage size={16} />,
        group: "Inventory",
      },
    ],
  ];
  return candidates.filter(([ok]) => ok).map(([, item]) => item);
}
