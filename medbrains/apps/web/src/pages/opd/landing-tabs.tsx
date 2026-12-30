import {
  IconCalendarStats,
  IconDeviceHeartMonitor,
  IconTransferIn,
  IconUsers,
} from "@tabler/icons-react";
import type { OverflowTabItem } from "@/components/ui";

/** Builds the OPD landing workspace tab list for `<OverflowTabBar>`. */
export function opdLandingTabs(t: (key: string) => string): OverflowTabItem[] {
  return [
    { value: "queue", label: t("queue"), icon: <IconUsers size={16} /> },
    {
      value: "vitals-counter",
      label: t("vitalsCounter.tab"),
      icon: <IconDeviceHeartMonitor size={16} />,
    },
    {
      value: "referral-tracking",
      label: t("referralTracking"),
      icon: <IconTransferIn size={16} />,
    },
    {
      value: "followup-compliance",
      label: t("followUpCompliance"),
      icon: <IconCalendarStats size={16} />,
    },
  ];
}
