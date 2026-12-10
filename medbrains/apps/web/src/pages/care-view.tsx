import { Select, Tabs } from "@mantine/core";
import { useHasPermission } from "@medbrains/stores";
import type { WardListRow } from "@medbrains/types";
import { P } from "@medbrains/types";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { PageHeader } from "@/components";
import { OverflowTabBar } from "@/components/ui";
import { useRequirePermission } from "@/hooks/useRequirePermission";
import { careViewService } from "@/services/careView.service";
import { AldreteTab } from "./care-view/AldreteTab";
import { CamIcuTab } from "./care-view/CamIcuTab";
import { Cha2ds2VascTab } from "./care-view/Cha2ds2VascTab";
import { ChildPughTab } from "./care-view/ChildPughTab";
import { CiwaArTab } from "./care-view/CiwaArTab";
import { CpotTab } from "./care-view/CpotTab";
import { Curb65Tab } from "./care-view/Curb65Tab";
import { buildCareViewTabs } from "./care-view/care-view-tabs";
import { DischargeTrackerTab } from "./care-view/DischargeTrackerTab";
import { EscalationsTab } from "./care-view/EscalationsTab";
import { GcsTab } from "./care-view/GcsTab";
import { GlasgowBlatchfordTab } from "./care-view/GlasgowBlatchfordTab";
import { HandoverTab } from "./care-view/HandoverTab";
import { HasBledTab } from "./care-view/HasBledTab";
import { HypoglycemiaTab } from "./care-view/HypoglycemiaTab";
import { MedReconciliationTab } from "./care-view/MedReconciliationTab";
import { MeldTab } from "./care-view/MeldTab";
import { MeowsTab } from "./care-view/MeowsTab";
import { MyTasksTab } from "./care-view/MyTasksTab";
import { News2Tab } from "./care-view/News2Tab";
import { NutritionTab } from "./care-view/NutritionTab";
import { PaediatricFluidTab } from "./care-view/PaediatricFluidTab";
import { PatientGridTab } from "./care-view/PatientGridTab";
import { PewsTab } from "./care-view/PewsTab";
import { SepsisBundleTab } from "./care-view/SepsisBundleTab";
import { SepsisTab } from "./care-view/SepsisTab";
import { SofaTab } from "./care-view/SofaTab";
import { VteTab } from "./care-view/VteTab";
import { WellsDvtTab } from "./care-view/WellsDvtTab";
import { WellsPeTab } from "./care-view/WellsPeTab";

export function CareViewPage() {
  useRequirePermission(P.CARE_VIEW.VIEW);

  const canMyTasks = useHasPermission(P.CARE_VIEW.MY_TASKS);
  const canHandover = useHasPermission(P.CARE_VIEW.HANDOVER);
  const canDischarge = useHasPermission(P.CARE_VIEW.DISCHARGE_TRACKER);
  const canManage = useHasPermission(P.CARE_VIEW.MANAGE_TASKS);

  const [selectedWard, setSelectedWard] = useState<string | null>(null);
  const canEws = useHasPermission(P.NURSE.EWS.VIEW);
  // A notification links straight to an escalation: ?tab=escalations&escalation=<id>.
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<string | null>(searchParams.get("tab") ?? "grid");

  // care_view.view opens the dashboard; the ward list is served under the IPD
  // codes. Refused, wardOptions collapses to just "All Wards" and the nursing
  // dashboard's ward picker reads as a hospital with no wards.
  const canListWards = useHasPermission(P.IPD.BED_DASHBOARD_VIEW);
  const { data: wards } = useQuery<WardListRow[]>({
    queryKey: ["wards"],
    queryFn: () => careViewService.listWards(),
    enabled: canListWards,
  });

  const wardOptions = [
    { value: "", label: "All Wards" },
    ...(wards?.map((ward) => ({ value: ward.id, label: ward.name })) ?? []),
  ];

  const careTabs = useMemo(
    () => buildCareViewTabs({ canEws, canMyTasks, canHandover, canDischarge }),
    [canEws, canMyTasks, canHandover, canDischarge],
  );

  return (
    <div>
      <PageHeader
        title="Care View"
        subtitle="Ward dashboard for nursing care"
        actions={
          <Select
            placeholder="Filter by ward"
            data={wardOptions}
            value={selectedWard ?? ""}
            onChange={(value) => setSelectedWard(value || null)}
            clearable
            w={250}
          />
        }
      />

      <Tabs value={activeTab} onChange={setActiveTab}>
        <OverflowTabBar
          items={careTabs}
          activeTab={activeTab ?? "grid"}
          onSelectTab={setActiveTab}
        />

        <Tabs.Panel value="grid" pt="md">
          <PatientGridTab wardId={selectedWard} />
        </Tabs.Panel>

        {canEws && (
          <Tabs.Panel value="escalations" pt="md">
            <EscalationsTab wardId={selectedWard} focusId={searchParams.get("escalation")} />
          </Tabs.Panel>
        )}

        {canMyTasks && (
          <Tabs.Panel value="tasks" pt="md">
            <MyTasksTab wardId={selectedWard} canManage={canManage} />
          </Tabs.Panel>
        )}

        {canHandover && (
          <Tabs.Panel value="handover" pt="md">
            <HandoverTab wardId={selectedWard} />
          </Tabs.Panel>
        )}

        {canDischarge && (
          <Tabs.Panel value="discharge" pt="md">
            <DischargeTrackerTab wardId={selectedWard} />
          </Tabs.Panel>
        )}

        <Tabs.Panel value="vte" pt="md">
          <VteTab />
        </Tabs.Panel>

        <Tabs.Panel value="news2" pt="md">
          <News2Tab />
        </Tabs.Panel>

        <Tabs.Panel value="sepsis" pt="md">
          <SepsisTab />
        </Tabs.Panel>

        <Tabs.Panel value="sepsis-bundle" pt="md">
          <SepsisBundleTab />
        </Tabs.Panel>

        <Tabs.Panel value="med-recon" pt="md">
          <MedReconciliationTab />
        </Tabs.Panel>

        <Tabs.Panel value="aldrete" pt="md">
          <AldreteTab />
        </Tabs.Panel>

        <Tabs.Panel value="meows" pt="md">
          <MeowsTab />
        </Tabs.Panel>

        <Tabs.Panel value="pews" pt="md">
          <PewsTab />
        </Tabs.Panel>

        <Tabs.Panel value="nutrition" pt="md">
          <NutritionTab />
        </Tabs.Panel>

        <Tabs.Panel value="hypoglycemia" pt="md">
          <HypoglycemiaTab />
        </Tabs.Panel>

        <Tabs.Panel value="gcs" pt="md">
          <GcsTab />
        </Tabs.Panel>

        <Tabs.Panel value="cam-icu" pt="md">
          <CamIcuTab />
        </Tabs.Panel>

        <Tabs.Panel value="cpot" pt="md">
          <CpotTab />
        </Tabs.Panel>

        <Tabs.Panel value="wells-pe" pt="md">
          <WellsPeTab />
        </Tabs.Panel>

        <Tabs.Panel value="cha2ds2-vasc" pt="md">
          <Cha2ds2VascTab />
        </Tabs.Panel>

        <Tabs.Panel value="has-bled" pt="md">
          <HasBledTab />
        </Tabs.Panel>

        <Tabs.Panel value="ciwa-ar" pt="md">
          <CiwaArTab />
        </Tabs.Panel>

        <Tabs.Panel value="child-pugh" pt="md">
          <ChildPughTab />
        </Tabs.Panel>

        <Tabs.Panel value="sofa" pt="md">
          <SofaTab />
        </Tabs.Panel>

        <Tabs.Panel value="meld" pt="md">
          <MeldTab />
        </Tabs.Panel>

        <Tabs.Panel value="curb-65" pt="md">
          <Curb65Tab />
        </Tabs.Panel>

        <Tabs.Panel value="glasgow-blatchford" pt="md">
          <GlasgowBlatchfordTab />
        </Tabs.Panel>

        <Tabs.Panel value="wells-dvt" pt="md">
          <WellsDvtTab />
        </Tabs.Panel>

        <Tabs.Panel value="paeds-fluid" pt="md">
          <PaediatricFluidTab />
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}
