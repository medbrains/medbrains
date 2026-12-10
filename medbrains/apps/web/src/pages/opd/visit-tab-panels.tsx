// The content of each OPD visit tab, keyed by the tab's hash value. Moved here
// from the encounter so the shell (tabs, header) and the content change apart.

import type { ReactNode } from "react";
import { PermissionGate } from "@/components/ui";
import { ConsultationTab } from "./consultation";
import { DiagnosesTab } from "./diagnoses";
import { HistoryTab, PhysicalExamTab, ROSTab } from "./documentation-tabs";
import { FollowUpTab } from "./follow-up";
import { InvestigationsTab } from "./investigations";
import { ChartsTab, VitalsTab } from "./lazy-parts";
import { PrescriptionsWorkspace } from "./prescriptions-workspace";
import { SpecialtyTab } from "./specialty-tab";
import { CertificatesTab } from "./tabs/certificates-tab";
import {
  ConsentsTab,
  DocketTab,
  FeedbackTab,
  PreAuthTab,
  ProceduresTab,
  ReferralsTab,
  RemindersTab,
  TimelineTab,
} from "./workflow-tabs";

/**
 * What each tab's endpoints actually accept.
 *
 * Every code here was read off the handler the tab calls, not chosen to look
 * plausible: `check-ui-permission-match` reports a tab whose gate and whose
 * endpoint disagree, and this table is the answer it checks against.
 *
 * A tab absent from this table is one whose required code has not been
 * established yet, and is left ungated rather than guessed — a wrong code
 * hides a tab from the clinician who is entitled to it, which is the worse
 * failure of the two.
 */
export const TAB_PERMISSIONS = {
  diagnoses: ["opd.diagnoses.list"],
  investigations: ["lab.orders.list", "lab.orders.create"],
  procedures: ["opd.procedures.list"],
  referrals: ["opd.referrals.list"],
  charts: ["opd.vitals.list", "opd.vitals.create"],
  timeline: ["patients.view"],
  certificates: ["opd.certificates.list"],
  reminders: ["opd.reminders.list"],
  consents: ["opd.consents.list"],
  docket: ["opd.schedule.list"],
  feedback: ["opd.feedback.list"],
} as const satisfies Record<string, readonly string[]>;

/** Everything a tab's content needs about the visit it sits in. */
export interface VisitTabContext {
  encounterId: string;
  patientId: string;
  patientName: string;
  uhid: string;
  doctorId: string | null;
  departmentId: string;
  canUpdate: boolean;
  /** Active allergen names, so the prescription writer can warn. */
  allergies: string[];
  /** Switches to another encounter workspace tab (e.g. "prescriptions"). */
  onOpenTab?: (tab: string) => void;
}

type Render = (c: VisitTabContext) => ReactNode;

/** Each tab's content. Gated tabs also gate here, for a deep link past the hidden tab. */
const PANELS: Readonly<Record<string, Render>> = {
  consultation: (c) => (
    <ConsultationTab encounterId={c.encounterId} patientId={c.patientId} onOpenTab={c.onOpenTab} />
  ),
  diagnoses: (c) => (
    <PermissionGate codes={TAB_PERMISSIONS.diagnoses} label="diagnoses">
      <DiagnosesTab encounterId={c.encounterId} patientId={c.patientId} />
    </PermissionGate>
  ),
  prescriptions: (c) => <PrescriptionsWorkspace {...c} />,
  investigations: (c) => (
    <PermissionGate codes={TAB_PERMISSIONS.investigations} label="investigations">
      <InvestigationsTab {...c} />
    </PermissionGate>
  ),
  vitals: (c) => <VitalsTab {...c} />,
  history: (c) => <HistoryTab encounterId={c.encounterId} />,
  ros: (c) => <ROSTab encounterId={c.encounterId} />,
  "physical-exam": (c) => <PhysicalExamTab encounterId={c.encounterId} />,
  followup: (c) => <FollowUpTab {...c} />,
  procedures: (c) => (
    <PermissionGate codes={TAB_PERMISSIONS.procedures} label="procedures">
      <ProceduresTab {...c} />
    </PermissionGate>
  ),
  referrals: (c) => (
    <PermissionGate codes={TAB_PERMISSIONS.referrals} label="referrals">
      <ReferralsTab {...c} />
    </PermissionGate>
  ),
  certificates: (c) => (
    <PermissionGate codes={TAB_PERMISSIONS.certificates} label="medical certificates">
      <CertificatesTab {...c} />
    </PermissionGate>
  ),
  specialty: (c) => <SpecialtyTab {...c} />,
  charts: (c) => (
    <PermissionGate codes={TAB_PERMISSIONS.charts} label="observation charts">
      <ChartsTab patientId={c.patientId} />
    </PermissionGate>
  ),
  timeline: (c) => (
    <PermissionGate codes={TAB_PERMISSIONS.timeline} label="this patient's timeline">
      <TimelineTab patientId={c.patientId} />
    </PermissionGate>
  ),
  reminders: (c) => (
    <PermissionGate codes={TAB_PERMISSIONS.reminders} label="reminders">
      <RemindersTab {...c} />
    </PermissionGate>
  ),
  consents: (c) => (
    <PermissionGate codes={TAB_PERMISSIONS.consents} label="consents">
      <ConsentsTab {...c} />
    </PermissionGate>
  ),
  "pre-auth": (c) => <PreAuthTab {...c} />,
  docket: () => (
    <PermissionGate codes={TAB_PERMISSIONS.docket} label="the doctor docket">
      <DocketTab />
    </PermissionGate>
  ),
  feedback: (c) => (
    <PermissionGate codes={TAB_PERMISSIONS.feedback} label="patient feedback">
      <FeedbackTab {...c} />
    </PermissionGate>
  ),
};

/** The content of one visit tab; nothing for a value no tab has. */
export function VisitTabPanel({ value, context }: { value: string; context: VisitTabContext }) {
  return <>{PANELS[value]?.(context) ?? null}</>;
}

/** Whether this user may open a tab, by the codes its endpoints accept. */
export function isVisitTabAllowed(
  value: string,
  hasAnyPermission: (codes: readonly string[]) => boolean,
) {
  const codes = (TAB_PERMISSIONS as Record<string, readonly string[] | undefined>)[value];
  return !codes || hasAnyPermission(codes);
}
