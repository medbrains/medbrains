import { Tabs } from "@mantine/core";
import { P } from "@medbrains/types";
import { useState } from "react";
import { PageHeader } from "@/components";
import { OverflowTabBar, type OverflowTabItem } from "@/components/ui";
import { useRequirePermission } from "@/hooks/useRequirePermission";

const BLOOD_BANK_TABS: OverflowTabItem[] = [
  { value: "donors", label: "Donors", group: "Operations" },
  { value: "inventory", label: "Inventory", group: "Operations" },
  { value: "crossmatch", label: "Crossmatch", group: "Operations" },
  { value: "transfusions", label: "Transfusions", group: "Operations" },
  { value: "returns", label: "Returns & MSBOS", group: "Operations" },
  { value: "coldchain", label: "Cold Chain", group: "Quality & Reports" },
  { value: "reports", label: "Reports", group: "Quality & Reports" },
  { value: "compliance", label: "Compliance", group: "Quality & Reports" },
];

import { ColdChainTab } from "./blood-bank/cold-chain-tab";
import { ComplianceTab } from "./blood-bank/compliance-tab";
import { CrossmatchTab } from "./blood-bank/crossmatch-tab";
import { DonorsTab } from "./blood-bank/donors-tab";
import { InventoryTab } from "./blood-bank/inventory-tab";
import { ReportsTab } from "./blood-bank/reports-tab";
import { ReturnsAndMsbosTab } from "./blood-bank/returns-msbos-tab";
import { TransfusionsTab } from "./blood-bank/transfusions-tab";

// Dropdown options for categorical fields
// ══════════════════════════════════════════════════════════
//  Main Page
// ══════════════════════════════════════════════════════════

export function BloodBankPage() {
  useRequirePermission(P.BLOOD_BANK.DONORS_LIST);
  const [activeTab, setActiveTab] = useState("donors");

  return (
    <div>
      <PageHeader title="Blood Bank" subtitle="Donor management, inventory & transfusion" />
      <Tabs value={activeTab} onChange={(v) => v && setActiveTab(v)}>
        <OverflowTabBar items={BLOOD_BANK_TABS} activeTab={activeTab} onSelectTab={setActiveTab} />
        <Tabs.Panel value="donors">
          <DonorsTab />
        </Tabs.Panel>
        <Tabs.Panel value="inventory">
          <InventoryTab />
        </Tabs.Panel>
        <Tabs.Panel value="crossmatch">
          <CrossmatchTab />
        </Tabs.Panel>
        <Tabs.Panel value="transfusions">
          <TransfusionsTab />
        </Tabs.Panel>
        <Tabs.Panel value="reports">
          <ReportsTab />
        </Tabs.Panel>
        <Tabs.Panel value="returns">
          <ReturnsAndMsbosTab />
        </Tabs.Panel>
        <Tabs.Panel value="coldchain">
          <ColdChainTab />
        </Tabs.Panel>
        <Tabs.Panel value="compliance">
          <ComplianceTab />
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}

// ══════════════════════════════════════════════════════════
//  Donors Tab
// ══════════════════════════════════════════════════════════

// ══════════════════════════════════════════════════════════
//  Inventory Tab
// ══════════════════════════════════════════════════════════

// ══════════════════════════════════════════════════════════
//  Crossmatch Tab
// ══════════════════════════════════════════════════════════

// ══════════════════════════════════════════════════════════
//  Transfusions Tab
// ══════════════════════════════════════════════════════════

// ══════════════════════════════════════════════════════════
//  Reports Tab (TTI + Hemovigilance)
// ══════════════════════════════════════════════════════════

// ══════════════════════════════════════════════════════════
//  Returns & MSBOS Tab
// ══════════════════════════════════════════════════════════
