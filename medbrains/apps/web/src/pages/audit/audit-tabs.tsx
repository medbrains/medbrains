import {
  IconAlertTriangle,
  IconBuildingStore,
  IconChartBar,
  IconEye,
  IconHistory,
  IconShieldCheck,
  IconShieldLock,
  IconUserSearch,
  IconUserShield,
} from "@tabler/icons-react";
import type { OverflowTabItem } from "@/components/ui";

const BASE_ACTIVITY_TABS: OverflowTabItem[] = [
  { value: "log", label: "Change Log", icon: <IconHistory size={15} />, group: "Activity" },
  {
    value: "user-activity",
    label: "User Activity",
    icon: <IconUserSearch size={15} />,
    group: "Activity",
  },
  {
    value: "timeline",
    label: "Entity Timeline",
    icon: <IconHistory size={15} />,
    group: "Activity",
  },
];

const ASSURANCE_TABS: OverflowTabItem[] = [
  {
    value: "integrity",
    label: "Chain Integrity",
    icon: <IconShieldCheck size={15} />,
    group: "Assurance",
  },
  { value: "stats", label: "Statistics", icon: <IconChartBar size={15} />, group: "Assurance" },
];

/** Builds all permission-gated Audit tabs for the single-line OverflowTabBar. */
export function buildAuditTabs(p: {
  access: boolean;
  breakGlass: boolean;
  privacy: boolean;
  processors: boolean;
}): OverflowTabItem[] {
  const security: Array<OverflowTabItem | false> = [
    p.access && {
      value: "access",
      label: "Access Log",
      icon: <IconEye size={15} />,
      group: "Security & Privacy",
    },
    p.access && {
      value: "access-alerts",
      label: "Access alerts",
      icon: <IconAlertTriangle size={15} />,
      group: "Security & Privacy",
    },
    p.breakGlass && {
      value: "break-glass",
      label: "Break-glass",
      icon: <IconShieldLock size={15} />,
      group: "Security & Privacy",
    },
    p.privacy && {
      value: "privacy-requests",
      label: "Privacy requests",
      icon: <IconUserShield size={15} />,
      group: "Security & Privacy",
    },
    p.processors && {
      value: "processors",
      label: "Data processors",
      icon: <IconBuildingStore size={15} />,
      group: "Security & Privacy",
    },
  ];
  return [
    ...BASE_ACTIVITY_TABS,
    ...security.filter((item): item is OverflowTabItem => Boolean(item)),
    ...ASSURANCE_TABS,
  ];
}
