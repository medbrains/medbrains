import { Tabs } from "@mantine/core";
import { useHasPermission } from "@medbrains/stores";
import { P } from "@medbrains/types";
import {
  IconCalendar,
  IconChartBar,
  IconEye,
  IconLinkPlus,
  IconRadar,
  IconRadioactive,
} from "@tabler/icons-react";
import { useSearchParams } from "react-router";
import { ClinicalEventProvider } from "@/components";
import { OverflowTabBar, type OverflowTabItem } from "@/components/ui";
import { useRequirePermission } from "@/hooks/useRequirePermission";
import { AppointmentsTab } from "./radiology/appointments-tab";
import { DicomStudiesTab } from "./radiology/dicom-studies-tab";
import { ExamsTab } from "./radiology/exams-tab";
import { ModalitiesTab } from "./radiology/modalities-tab";
import { RadiationSafetyTab } from "./radiology/radiation-safety-tab";
import { RadiologyOrdersTab } from "./radiology/radiology-orders-tab";
import { TatAnalyticsTab } from "./radiology/tat-analytics-tab";
import { UnmatchedStudiesTab } from "./radiology/unmatched-studies-tab";

// ══════════════════════════════════════════════════════════
//  Main Page
// ══════════════════════════════════════════════════════════

export function RadiologyPage() {
  useRequirePermission(P.RADIOLOGY.ORDERS_LIST);
  // Addressable so a link can land on a tab. Radiology has no per-study route
  // — it is tabs over a drawer — so this plus ?order_id= is how a study is
  // reached from a patient's chart.
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get("tab") ?? "orders";
  // The queue shows the names a modality wrote: the radiology desk's only.
  const canReconcile = useHasPermission(P.RADIOLOGY.STUDIES_RECONCILE);
  // Staff doses are personal health data: the RSO's registers only.
  const canKeepSafety = useHasPermission(P.RADIOLOGY.RADIATION_SAFETY_MANAGE);

  /** Persists the active radiology tab to the URL and clears stale order selection. */
  const handleTabChange = (value: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (value) {
      next.set("tab", value);
    } else {
      next.delete("tab");
    }
    // Leaving the orders tab drops the study the drawer was opened for,
    // so a stale order_id cannot reopen it on the way back.
    if (value !== "orders") {
      next.delete("order_id");
    }
    setSearchParams(next, { replace: true });
  };

  const radiologyTabs: OverflowTabItem[] = [
    { value: "orders", label: "Orders", icon: <IconRadar size={16} />, group: "Worklist" },
    { value: "dicom", label: "DICOM Studies", icon: <IconEye size={16} />, group: "Worklist" },
    {
      value: "appointments",
      label: "Appointments",
      icon: <IconCalendar size={16} />,
      group: "Worklist",
    },
    { value: "modalities", label: "Modalities", group: "Setup" },
    { value: "exams", label: "Exams", group: "Setup" },
    ...(canReconcile
      ? [
          {
            value: "unmatched",
            label: "Unmatched studies",
            icon: <IconLinkPlus size={16} />,
            group: "Worklist",
          },
        ]
      : []),
    ...(canKeepSafety
      ? [
          {
            value: "safety",
            label: "Radiation safety",
            icon: <IconRadioactive size={16} />,
            group: "Compliance",
          },
        ]
      : []),
    { value: "tat", label: "TAT Analytics", icon: <IconChartBar size={16} />, group: "Reports" },
  ];

  return (
    <ClinicalEventProvider moduleCode="radiology" contextCode="radiology-orders">
      <Tabs value={activeTab} onChange={handleTabChange}>
        <OverflowTabBar
          items={radiologyTabs}
          activeTab={activeTab}
          onSelectTab={(v) => handleTabChange(v)}
        />

        <Tabs.Panel value="orders" pt="md">
          <RadiologyOrdersTab />
        </Tabs.Panel>
        <Tabs.Panel value="modalities" pt="md">
          <ModalitiesTab />
        </Tabs.Panel>
        <Tabs.Panel value="exams" pt="md">
          <ExamsTab />
        </Tabs.Panel>
        <Tabs.Panel value="appointments" pt="md">
          <AppointmentsTab />
        </Tabs.Panel>
        <Tabs.Panel value="dicom" pt="md">
          <DicomStudiesTab />
        </Tabs.Panel>
        {canReconcile && (
          <Tabs.Panel value="unmatched" pt="md">
            <UnmatchedStudiesTab />
          </Tabs.Panel>
        )}
        {canKeepSafety && (
          <Tabs.Panel value="safety" pt="md">
            <RadiationSafetyTab />
          </Tabs.Panel>
        )}
        <Tabs.Panel value="tat" pt="md">
          <TatAnalyticsTab />
        </Tabs.Panel>
      </Tabs>
    </ClinicalEventProvider>
  );
}
