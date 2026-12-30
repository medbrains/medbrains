// IPD AnalyticsTab — split from pharmacy.tsx (pure move).

import { SegmentedControl, Stack } from "@mantine/core";
import { useState } from "react";
import { AbcVedView } from "./abc-ved-view";
import { ConsumptionView } from "./consumption-view";
import { PharmacyAnalyticsCharts } from "./PharmacyAnalyticsCharts";
import { UtilizationView } from "./utilization-view";

/** Pharmacy Analytics & Reports workspace tab with visual KPI charts and drill-down tables. */
export function AnalyticsTab() {
  const [view, setView] = useState("visual-suite");

  return (
    <Stack>
      <SegmentedControl
        value={view}
        onChange={setView}
        data={[
          { label: "Visual Suite", value: "visual-suite" },
          { label: "Consumption", value: "consumption" },
          { label: "ABC-VED", value: "abc-ved" },
          { label: "Drug Utilization", value: "utilization" },
        ]}
      />
      {view === "visual-suite" && <PharmacyAnalyticsCharts />}
      {view === "consumption" && <ConsumptionView />}
      {view === "abc-ved" && <AbcVedView />}
      {view === "utilization" && <UtilizationView />}
    </Stack>
  );
}
