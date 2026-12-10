import {
  IconAlertTriangle,
  IconBuildingBank,
  IconCalendarCheck,
  IconChartBar,
  IconClipboardList,
  IconCoin,
  IconCreditCard,
  IconDatabase,
  IconDiscount,
  IconFileInvoice,
  IconMoneybag,
  IconPackage,
  IconRefresh,
  IconReportMoney,
  IconScale,
  IconSettings,
  IconShieldCheck,
  IconTags,
  IconTransferIn,
  IconWallet,
} from "@tabler/icons-react";
import type { TFunction } from "i18next";
import { useMemo } from "react";
import type { OverflowTabItem } from "@/components/ui";
import { ChargeAttentionCount } from "./charge-attention/ChargeAttentionCount";

export interface BillingTabPermissions {
  canDayClose: boolean;
  canAudit: boolean;
  canCredit: boolean;
  canGst: boolean;
  canJournal: boolean;
  canBankRecon: boolean;
  canErp: boolean;
  canConcessions: boolean;
  canChargeAttention: boolean;
  canSettlements: boolean;
  canReconcile: boolean;
  canAdvances: boolean;
  canCorporate: boolean;
  canReports: boolean;
}

/** Core Billing & Collections tabs shown first in the Billing tab bar. */
function coreBillingTabs(t: TFunction, p: BillingTabPermissions): OverflowTabItem[] {
  const items: Array<OverflowTabItem | false> = [
    {
      value: "invoices",
      label: t("invoices"),
      icon: <IconFileInvoice size={16} />,
      group: "Billing",
    },
    p.canAdvances && {
      value: "advances",
      label: t("advances"),
      icon: <IconWallet size={16} />,
      group: "Billing",
    },
    {
      value: "refunds",
      label: t("refunds&Credits"),
      icon: <IconRefresh size={16} />,
      group: "Billing",
    },
    p.canCorporate && {
      value: "insurance",
      label: t("insuranceClaims"),
      icon: <IconShieldCheck size={16} />,
      group: "Collections & Claims",
    },
    {
      value: "installments",
      label: "EMI / Installments",
      icon: <IconCreditCard size={16} />,
      group: "Collections & Claims",
    },
    p.canCorporate && {
      value: "corporate",
      label: t("corporate"),
      icon: <IconBuildingBank size={16} />,
      group: "Collections & Claims",
    },
    {
      value: "charge-master",
      label: t("chargeMaster"),
      icon: <IconTags size={16} />,
      group: "Catalog",
    },
    { value: "packages", label: t("packages"), icon: <IconPackage size={16} />, group: "Catalog" },
    {
      value: "rate-plans",
      label: t("ratePlans"),
      icon: <IconCreditCard size={16} />,
      group: "Catalog",
    },
    p.canReports && {
      value: "reports",
      label: t("reports"),
      icon: <IconChartBar size={16} />,
      group: "Reports & Accounting",
    },
    p.canReports && {
      value: "financial-mis",
      label: t("financialMis"),
      icon: <IconCoin size={16} />,
      group: "Reports & Accounting",
    },
  ];
  return items.filter((x): x is OverflowTabItem => Boolean(x));
}

/** Builds all permission-gated Billing tabs for the single-line OverflowTabBar. */
export function buildBillingTabs(t: TFunction, p: BillingTabPermissions): OverflowTabItem[] {
  const gated: Array<OverflowTabItem | false> = [
    p.canChargeAttention && {
      value: "charge-attention",
      label: "Charges needing attention",
      icon: <IconAlertTriangle size={16} />,
      badge: <ChargeAttentionCount />,
      group: "Billing",
    },
    p.canDayClose && {
      value: "day-close",
      label: t("dayClose"),
      icon: <IconCalendarCheck size={16} />,
      group: "Billing",
    },
    p.canSettlements && {
      value: "insurance-settlements",
      label: "Insurance settlements",
      icon: <IconShieldCheck size={16} />,
      group: "Collections & Claims",
    },
    p.canCredit && {
      value: "credit-patients",
      label: t("creditPatients"),
      icon: <IconMoneybag size={16} />,
      group: "Collections & Claims",
    },
    p.canConcessions && {
      value: "concessions",
      label: "Concessions",
      icon: <IconDiscount size={16} />,
      group: "Collections & Claims",
    },
    p.canReconcile && {
      value: "payment-exceptions",
      label: t("paymentExceptions"),
      icon: <IconAlertTriangle size={16} />,
      group: "Collections & Claims",
    },
    p.canGst && {
      value: "gst-tds",
      label: t("gst&Tds"),
      icon: <IconReportMoney size={16} />,
      group: "Reports & Accounting",
    },
    p.canJournal && {
      value: "journal",
      label: t("journalEntries"),
      icon: <IconScale size={16} />,
      group: "Reports & Accounting",
    },
    p.canBankRecon && {
      value: "bank-recon",
      label: t("bankRecon"),
      icon: <IconTransferIn size={16} />,
      group: "Reports & Accounting",
    },
    p.canErp && {
      value: "erp-export",
      label: t("erpExport"),
      icon: <IconDatabase size={16} />,
      group: "Reports & Accounting",
    },
    p.canAudit && {
      value: "audit-log",
      label: t("auditLog"),
      icon: <IconClipboardList size={16} />,
      group: "Reports & Accounting",
    },
    { value: "settings", label: t("settings"), icon: <IconSettings size={16} />, group: "Setup" },
  ];
  return [...coreBillingTabs(t, p), ...gated.filter((x): x is OverflowTabItem => Boolean(x))];
}

/** Memoized Billing tabs + visible tab value set for URL tab validation. */
export function useBillingTabs(t: TFunction, p: BillingTabPermissions) {
  const tabs = useMemo(
    () => buildBillingTabs(t, p),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      t,
      p.canDayClose,
      p.canAudit,
      p.canCredit,
      p.canGst,
      p.canJournal,
      p.canBankRecon,
      p.canErp,
      p.canConcessions,
      p.canChargeAttention,
      p.canSettlements,
      p.canReconcile,
      p.canAdvances,
      p.canCorporate,
      p.canReports,
    ],
  );
  const visible = useMemo(() => new Set(tabs.map((item) => item.value)), [tabs]);
  return { tabs, visible };
}
