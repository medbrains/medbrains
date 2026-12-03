// The OPD visit's tabs on a large screen: four a doctor works through in every
// visit, and "More" holding the rest. Nothing is removed, only demoted; each
// tab keeps its own hash value so links into it (`#vitals`, `#prescriptions`)
// still land on it.

/** One tab of the visit: its hash value and the full-word label shown. */
export interface VisitTab {
  value: string;
  label: string;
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

/** Reference and occasional work, one click away under "More". */
export const MORE_VISIT_TABS: readonly VisitTab[] = [
  { value: "vitals", label: "Vitals" },
  { value: "history", label: "History" },
  { value: "ros", label: "Review of systems" },
  { value: "physical-exam", label: "Physical exam" },
  { value: "followup", label: "Follow-up" },
  { value: "procedures", label: "Procedures" },
  { value: "referrals", label: "Referrals" },
  { value: "certificates", label: "Certificates" },
  { value: "specialty", label: "Specialty" },
  { value: "charts", label: "Charts" },
  { value: "timeline", label: "Timeline" },
  { value: "reminders", label: "Reminders" },
  { value: "consents", label: "Consents" },
  { value: "pre-auth", label: "Pre-authorisation" },
  { value: "docket", label: "Docket" },
  { value: "feedback", label: "Feedback" },
];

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
