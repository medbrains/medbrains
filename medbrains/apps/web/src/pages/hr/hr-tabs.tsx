import {
  IconCalendar,
  IconCalendarMonth,
  IconClock,
  IconFlag,
  IconHeartbeat,
  IconMapPin,
  IconSchool,
  IconShieldCheck,
  IconUsers,
} from "@tabler/icons-react";
import type { OverflowTabItem } from "@/components/ui";

const ALWAYS_HR_TABS: OverflowTabItem[] = [
  { value: "employees", label: "Employees", icon: <IconUsers size={16} />, group: "People" },
  {
    value: "attendance",
    label: "Attendance",
    icon: <IconClock size={16} />,
    group: "Time & Roster",
  },
  {
    value: "duty-hours",
    label: "Duty Hours",
    icon: <IconHeartbeat size={16} />,
    group: "Time & Roster",
  },
  { value: "leave", label: "Leave", icon: <IconCalendar size={16} />, group: "Time & Roster" },
  {
    value: "roster",
    label: "Duty Roster",
    icon: <IconCalendar size={16} />,
    group: "Time & Roster",
  },
  { value: "training", label: "Training", icon: <IconSchool size={16} />, group: "Governance" },
  {
    value: "compliance",
    label: "Compliance",
    icon: <IconShieldCheck size={16} />,
    group: "Governance",
  },
];

/** Builds all permission-gated HR tabs for the single-line OverflowTabBar. */
export function buildHrTabs(p: {
  leave: boolean;
  holidays: boolean;
  geofence: boolean;
}): OverflowTabItem[] {
  const gated: Array<OverflowTabItem | false> = [
    p.leave && {
      value: "calendar",
      label: "Calendar",
      icon: <IconCalendarMonth size={16} />,
      group: "People",
    },
    p.holidays && {
      value: "holidays",
      label: "Holidays",
      icon: <IconFlag size={16} />,
      group: "Time & Roster",
    },
    p.geofence && {
      value: "geofence",
      label: "Geofence",
      icon: <IconMapPin size={16} />,
      group: "Governance",
    },
  ];
  const extras = gated.filter((item): item is OverflowTabItem => Boolean(item));
  return [
    ...extras.filter((i) => i.value === "calendar"),
    ...ALWAYS_HR_TABS.slice(0, 5),
    ...extras.filter((i) => i.value === "holidays"),
    ...ALWAYS_HR_TABS.slice(5, 6),
    ...extras.filter((i) => i.value === "geofence"),
    ...ALWAYS_HR_TABS.slice(6, 7),
  ];
}
