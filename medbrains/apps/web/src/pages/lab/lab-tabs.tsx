import { useHasPermission } from "@medbrains/stores";
import { P } from "@medbrains/types";
import type { TFunction } from "i18next";
import type { OverflowTabItem } from "@/components/ui";

/** Resolves Lab tab permissions and returns the ordered `<OverflowTabBar>` items. */
export function useLabTabs(t: TFunction) {
  const canQc = useHasPermission(P.LAB.QC_LIST);
  const canPhlebotomy = useHasPermission(P.LAB.PHLEBOTOMY_LIST);
  const canOutsourced = useHasPermission(P.LAB.OUTSOURCED_LIST);
  const canAnalyserReview = useHasPermission(P.LAB.RESULTS_ANALYSER_REVIEW);
  const canSamples = useHasPermission(P.LAB.SAMPLES_LIST);
  const canSpecialized = useHasPermission(P.LAB.SPECIALIZED_LIST);
  const canB2b = useHasPermission(P.LAB.B2B_LIST);
  const canDispatchList = useHasPermission(P.LAB.DISPATCH_LIST);
  const canManageDelivery = useHasPermission(P.LAB.REPORT_DELIVERY_MANAGE);

  const candidates: Array<[boolean, OverflowTabItem]> = [
    [true, { value: "orders", label: t("orders"), group: "Worklist" }],
    [canPhlebotomy, { value: "phlebotomy", label: t("phlebotomy"), group: "Worklist" }],
    [canSamples, { value: "samples", label: t("sampleMgmt"), group: "Worklist" }],
    [canAnalyserReview, { value: "analyser-review", label: "Analyser review", group: "Worklist" }],
    [
      canDispatchList || canManageDelivery,
      { value: "dispatch", label: "Dispatch", group: "Reporting" },
    ],
    [canQc, { value: "qc", label: t("qc&Compliance"), group: "Compliance" }],
    [true, { value: "catalog", label: t("testCatalog"), group: "Setup" }],
    [true, { value: "panels", label: t("panelsProfiles"), group: "Setup" }],
    [canSpecialized, { value: "specialized", label: t("specialized"), group: "Reporting" }],
    [canB2b, { value: "b2b", label: t("b2b"), group: "Operations" }],
    [canOutsourced, { value: "outsourced", label: t("outsourced"), group: "Operations" }],
    [true, { value: "calculators", label: t("calculators"), group: "Reference" }],
  ];
  return {
    items: candidates.filter(([ok]) => ok).map(([, item]) => item),
    canQc,
    canPhlebotomy,
    canOutsourced,
    canAnalyserReview,
    canSamples,
    canSpecialized,
    canB2b,
    canDispatchList,
    canManageDelivery,
  };
}
