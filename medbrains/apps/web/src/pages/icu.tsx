import { AnalyticsTab } from "./icu/analytics-tab";
import { DevicesTab } from "./icu/devices-tab";
import { FlowsheetsTab } from "./icu/flowsheets-tab";
import { NeonatalTab } from "./icu/neonatal-tab";
import { NutritionTab } from "./icu/nutrition-tab";
import { ScoresTab } from "./icu/scores-tab";
import { VentilatorTab } from "./icu/ventilator-tab";
import "@mantine/charts/styles.css";
import { Tabs } from "@mantine/core";
import { P } from "@medbrains/types";
import {
  IconBabyCarriage,
  IconChartBar,
  IconHeartbeat,
  IconLungs,
  IconReportMedical,
  IconStethoscope,
  IconToolsKitchen2,
} from "@tabler/icons-react";
import { useState } from "react";
import { PageHeader } from "@/components";
import { OverflowTabBar, type OverflowTabItem } from "@/components/ui";
import { useRequirePermission } from "@/hooks/useRequirePermission";
import { IcuBedPickerStrip } from "./icu/IcuBedPickerStrip";

const ICU_TABS: OverflowTabItem[] = [
  { value: "flowsheets", label: "Flowsheets", icon: <IconHeartbeat size={16} />, group: "Bedside" },
  { value: "ventilator", label: "Ventilator", icon: <IconLungs size={16} />, group: "Bedside" },
  { value: "scores", label: "Scores", icon: <IconReportMedical size={16} />, group: "Bedside" },
  { value: "devices", label: "Devices", icon: <IconStethoscope size={16} />, group: "Bedside" },
  { value: "nutrition", label: "Nutrition", icon: <IconToolsKitchen2 size={16} />, group: "Care" },
  { value: "nicu", label: "NICU", icon: <IconBabyCarriage size={16} />, group: "Care" },
  { value: "analytics", label: "Analytics", icon: <IconChartBar size={16} />, group: "Reports" },
];

// ── Score type labels ────────────────────────────────────────

// ── Hemodynamic Trends Chart ─────────────────────────────────

// ── Infusion Tracker ─────────────────────────────────────────

// ── Flowsheets Tab ──────────────────────────────────────────

// ── Scores Tab ──────────────────────────────────────────────

// ── Neonatal Tab ────────────────────────────────────────────

export function IcuPage() {
  useRequirePermission(P.ICU.FLOWSHEETS_LIST);

  const [admissionId, setAdmissionId] = useState("");
  const [activeTab, setActiveTab] = useState("flowsheets");

  return (
    <div>
      <PageHeader
        title="ICU / Critical Care"
        subtitle="Flowsheets, ventilator management, scoring, device tracking, nutrition, and NICU"
      />

      <IcuBedPickerStrip admissionId={admissionId} onChange={setAdmissionId} />

      <Tabs value={activeTab} onChange={(v) => v && setActiveTab(v)} mt="md">
        <OverflowTabBar items={ICU_TABS} activeTab={activeTab} onSelectTab={setActiveTab} />

        <Tabs.Panel value="flowsheets" pt="md">
          <FlowsheetsTab admissionId={admissionId} />
        </Tabs.Panel>
        <Tabs.Panel value="ventilator" pt="md">
          <VentilatorTab admissionId={admissionId} />
        </Tabs.Panel>
        <Tabs.Panel value="scores" pt="md">
          <ScoresTab admissionId={admissionId} />
        </Tabs.Panel>
        <Tabs.Panel value="devices" pt="md">
          <DevicesTab admissionId={admissionId} />
        </Tabs.Panel>
        <Tabs.Panel value="nutrition" pt="md">
          <NutritionTab admissionId={admissionId} />
        </Tabs.Panel>
        <Tabs.Panel value="nicu" pt="md">
          <NeonatalTab admissionId={admissionId} />
        </Tabs.Panel>
        <Tabs.Panel value="analytics" pt="md">
          <AnalyticsTab />
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}
