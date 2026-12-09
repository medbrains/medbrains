import {
  IconArrowRight,
  IconCalendarPlus,
  IconCertificate,
  IconChartLine,
  IconClipboardList,
  IconFileCheck,
  IconFlask,
  IconHeartbeat,
  IconHistory,
  IconMedicalCross,
  IconMessage,
  IconNotebook,
  IconPill,
  IconShieldCheck,
  IconStar,
  IconStethoscope,
  IconTimeline,
} from "@tabler/icons-react";
import { useMemo } from "react";
import { OverflowTabBar, type OverflowTabItem } from "@/components/ui";

/** Ordered by doctor consultation flow so the highest-frequency tabs stay visible first. */
const ALL_TABS: readonly OverflowTabItem[] = [
  {
    value: "consultation",
    icon: <IconNotebook size={15} />,
    label: "Consultation",
    group: "Workup",
  },
  { value: "vitals", icon: <IconHeartbeat size={15} />, label: "Vitals", group: "Workup" },
  {
    value: "prescriptions",
    icon: <IconPill size={15} />,
    label: "Prescriptions",
    group: "Assessment & orders",
  },
  {
    value: "diagnoses",
    icon: <IconStar size={15} />,
    label: "Diagnoses",
    group: "Assessment & orders",
  },
  {
    value: "investigations",
    icon: <IconFlask size={15} />,
    label: "Investigations",
    group: "Assessment & orders",
  },
  { value: "history", icon: <IconHistory size={15} />, label: "History", group: "Workup" },
  {
    value: "physical-exam",
    icon: <IconStethoscope size={15} />,
    label: "Physical Exam",
    group: "Workup",
  },
  {
    value: "procedures",
    icon: <IconMedicalCross size={15} />,
    label: "Procedures",
    group: "Assessment & orders",
  },
  {
    value: "followup",
    icon: <IconCalendarPlus size={15} />,
    label: "Follow-up",
    group: "Close the visit",
  },
  {
    value: "referrals",
    icon: <IconArrowRight size={15} />,
    label: "Referrals",
    group: "Assessment & orders",
  },
  { value: "ros", icon: <IconClipboardList size={15} />, label: "ROS", group: "Workup" },
  {
    value: "specialty",
    icon: <IconStethoscope size={15} />,
    label: "Specialty",
    group: "Assessment & orders",
  },
  {
    value: "certificates",
    icon: <IconCertificate size={15} />,
    label: "Certificates",
    group: "Close the visit",
  },
  { value: "charts", icon: <IconChartLine size={15} />, label: "Charts", group: "Reference" },
  { value: "timeline", icon: <IconTimeline size={15} />, label: "Timeline", group: "Reference" },
  { value: "reminders", icon: <IconNotebook size={15} />, label: "Reminders", group: "Reference" },
  { value: "consents", icon: <IconFileCheck size={15} />, label: "Consents", group: "Reference" },
  { value: "pre-auth", icon: <IconShieldCheck size={15} />, label: "Pre-Auth", group: "Reference" },
  { value: "docket", icon: <IconStar size={15} />, label: "Docket", group: "Reference" },
  { value: "feedback", icon: <IconMessage size={15} />, label: "Feedback", group: "Reference" },
];

interface EncounterNavProps {
  activeTab: string;
  /** Whether the caller may open a tab; a tab they may not is not shown. */
  isTabAllowed: (value: string) => boolean;
  /** Switches tabs when selecting an item from the overflow More menu. */
  onSelectTab: (value: string) => void;
  /** Count of AI-dictated medicines queued for the prescription pad. */
  queuedRxCount?: number;
}

/**
 * Horizontal single-line encounter submenu bar powered by shared `<OverflowTabBar>`:
 * zero horizontal scroll; overflowing and reference tabs fold cleanly into `More`.
 */
export function EncounterNav({
  activeTab,
  isTabAllowed,
  onSelectTab,
  queuedRxCount = 0,
}: EncounterNavProps) {
  const items = useMemo(
    () =>
      ALL_TABS.filter((tab) => isTabAllowed(tab.value)).map((tab) =>
        tab.value === "prescriptions" && queuedRxCount > 0 ? { ...tab, badge: queuedRxCount } : tab,
      ),
    [isTabAllowed, queuedRxCount],
  );

  return <OverflowTabBar items={items} activeTab={activeTab} onSelectTab={onSelectTab} px={24} />;
}
