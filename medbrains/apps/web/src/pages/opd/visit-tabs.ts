// The OPD visit's tabs on a large screen: four a doctor works through in every
// visit, and "More" holding the rest. Nothing is removed, only demoted; each
// tab keeps its own hash value so links into it (`#vitals`, `#prescriptions`)
// still land on it.

import {
  IconArrowRight,
  IconCalendarPlus,
  IconCertificate,
  IconChartLine,
  IconClipboardList,
  IconFileCheck,
  IconHeartbeat,
  IconHistory,
  IconMedicalCross,
  IconMessage,
  IconNotebook,
  IconShieldCheck,
  IconStar,
  IconStethoscope,
  IconTimeline,
  type TablerIcon,
} from "@tabler/icons-react";

/** The old rail's group names, which doctors already know. */
export const ASSESSMENT = "Assessment & orders";
const OTHER = "Admin & other";

/** One tab of the visit: its hash value and the full-word label shown. */
export interface VisitTab {
  value: string;
  label: string;
}

/** A section under More: a tab, with the old rail's icon and group. */
export interface MoreSection extends VisitTab {
  icon: TablerIcon;
  group: string;
}

/** The value of the tab that holds every rarely used section. */
export const MORE_TAB = "more";

/** The tabs of every visit, in the order a consultation runs. */
export const PRIMARY_VISIT_TABS: readonly VisitTab[] = [
  { value: "consultation", label: "Consultation" },
  { value: "diagnoses", label: "Diagnoses" },
  { value: "prescriptions", label: "Prescriptions" },
  { value: "investigations", label: "Orders" },
];

/**
 * Every section the old left rail had, under More, in the rail's groups and
 * with its icons, so a doctor finds them where they were. In group order.
 */
export const MORE_VISIT_TABS: readonly MoreSection[] = [
  { value: "vitals", label: "Vitals", icon: IconHeartbeat, group: "Workup" },
  { value: "history", label: "History", icon: IconHistory, group: "Workup" },
  { value: "ros", label: "Review of systems", icon: IconClipboardList, group: "Workup" },
  { value: "physical-exam", label: "Physical exam", icon: IconStethoscope, group: "Workup" },
  { value: "procedures", label: "Procedures", icon: IconMedicalCross, group: ASSESSMENT },
  { value: "referrals", label: "Referrals", icon: IconArrowRight, group: ASSESSMENT },
  { value: "followup", label: "Follow-up", icon: IconCalendarPlus, group: ASSESSMENT },
  { value: "timeline", label: "Timeline", icon: IconTimeline, group: "Records" },
  { value: "charts", label: "Charts", icon: IconChartLine, group: "Records" },
  { value: "certificates", label: "Certificates", icon: IconCertificate, group: "Records" },
  { value: "consents", label: "Consents", icon: IconFileCheck, group: "Records" },
  { value: "docket", label: "Docket", icon: IconStar, group: "Records" },
  { value: "pre-auth", label: "Pre-authorisation", icon: IconShieldCheck, group: OTHER },
  { value: "reminders", label: "Reminders", icon: IconNotebook, group: OTHER },
  { value: "specialty", label: "Specialty", icon: IconStethoscope, group: OTHER },
  { value: "feedback", label: "Feedback", icon: IconMessage, group: OTHER },
];

/** Sections in their groups, in order, dropping a group left empty by permissions. */
export function groupMoreSections(sections: readonly MoreSection[]) {
  const groups = new Map<string, MoreSection[]>();
  for (const section of sections) {
    groups.set(section.group, [...(groups.get(section.group) ?? []), section]);
  }
  return [...groups].map(([label, items]) => ({ label, items }));
}

/** The brick each tab belongs to, where that brick can be switched off on its own. */
const TAB_BRICK: Readonly<Record<string, string>> = {
  investigations: "lab",
};

/** What decides whether this user, at this hospital, sees a tab. */
export interface VisitTabAccess {
  /** Whether the user holds what the tab's endpoints need. */
  isTabAllowed: (value: string) => boolean;
  /** Bricks switched off for the hospital. */
  disabledModules: ReadonlySet<string>;
}

/**
 * The tabs this user sees: a tab whose permission they lack, or whose brick
 * the hospital has switched off, is hidden rather than shown and refused.
 */
export function visibleVisitTabs(access: VisitTabAccess) {
  /** Whether this one tab is shown: permission held and brick on. */
  const shown = (tab: VisitTab) => {
    const brick = TAB_BRICK[tab.value];
    return access.isTabAllowed(tab.value) && !(brick && access.disabledModules.has(brick));
  };
  return {
    primary: PRIMARY_VISIT_TABS.filter(shown),
    more: MORE_VISIT_TABS.filter(shown),
  };
}

/** The top-level tab that holds a section: itself when primary, else "More". */
export function topTabFor(value: string): string {
  return PRIMARY_VISIT_TABS.some((tab) => tab.value === value) ? value : MORE_TAB;
}

/** How much this visit already holds, by what the visit's own reads returned. */
export interface VisitTabCounts {
  diagnoses: number;
  /** Drug lines across every prescription of the visit. */
  drugs: number;
  orders: number;
}

/**
 * The short text beside each front tab: "2", "3 drugs". A tab with nothing
 * yet, or whose read failed, shows nothing rather than "0", so a failure is
 * never shown as an empty visit.
 */
export function visitTabStatuses(counts: VisitTabCounts): Record<string, string> {
  const out: Record<string, string> = {};
  if (counts.diagnoses > 0) out.diagnoses = String(counts.diagnoses);
  if (counts.drugs > 0)
    out.prescriptions = `${counts.drugs} ${counts.drugs === 1 ? "drug" : "drugs"}`;
  if (counts.orders > 0) out.investigations = String(counts.orders);
  return out;
}
