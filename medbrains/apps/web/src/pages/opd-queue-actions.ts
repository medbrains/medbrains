import type {
  ClinicalEventName,
  Diagnosis,
  PrescriptionWithItems,
  QueueEntry,
  QueueStatus,
} from "@medbrains/types";
import { P } from "@medbrains/types";
import { nextOpenVisitStep } from "./opd/open-visit-steps";

export type OpdQueueRowActionId =
  | "record_vitals"
  | "open_visit"
  | "call_patient"
  | "start_consultation"
  | "complete_visit"
  | "mark_no_show";

export interface OpdQueueRowActionPermissions {
  canManageToken: boolean;
  canOpenVisit: boolean;
  canRecordVitals: boolean;
}

interface OpdQueueRowActionDefinition {
  id: OpdQueueRowActionId;
  label: string;
  requiredPermissions: readonly string[];
  permissionMode?: "all" | "any";
  activatesAfter: readonly ClinicalEventName[];
  allowedStatuses: readonly QueueStatus[];
  disabledStatusReason: string;
  showWhenStatusBlocked?: boolean;
  permitted: (permissions: OpdQueueRowActionPermissions) => boolean;
  /** A status rule that depends on who is asking; overrides `allowedStatuses` when present. */
  statusAllowed?: (status: string, permissions: OpdQueueRowActionPermissions) => boolean;
}

export interface ResolvedOpdQueueRowAction
  extends Omit<OpdQueueRowActionDefinition, "permitted" | "statusAllowed"> {
  enabled: boolean;
  visible: boolean;
  disabledReasonText: string | null;
}

const ENCOUNTER_CREATED: readonly ClinicalEventName[] = ["opd.encounter.created"];
const WAITING: readonly QueueStatus[] = ["waiting"];
const CALLED: readonly QueueStatus[] = ["called"];
// The server completes a called or started row (`complete_queue_entry`); one rule for every surface.
const COMPLETABLE: readonly QueueStatus[] = ["called", "in_consultation"];
const CALLABLE: readonly QueueStatus[] = ["waiting", "called"];
const VISIT_OPENABLE: readonly QueueStatus[] = ["called", "in_consultation", "completed"];
const VITALS_ALLOWED: readonly QueueStatus[] = ["waiting", "called", "in_consultation"];

export const OPD_QUEUE_ROW_ACTIONS: readonly OpdQueueRowActionDefinition[] = [
  {
    activatesAfter: ENCOUNTER_CREATED,
    allowedStatuses: VITALS_ALLOWED,
    disabledStatusReason:
      "Vitals are available while the patient is waiting, called, or in consultation",
    id: "record_vitals",
    label: "Record vitals",
    permissionMode: "any",
    permitted: (permissions) => permissions.canRecordVitals,
    requiredPermissions: [P.OPD.VISIT_UPDATE, P.NURSE.VITALS_RECORD],
  },
  {
    activatesAfter: ENCOUNTER_CREATED,
    allowedStatuses: VISIT_OPENABLE,
    disabledStatusReason: "Call patient before opening OPD visit",
    id: "open_visit",
    label: "Open OPD visit",
    permitted: (permissions) => permissions.canOpenVisit,
    requiredPermissions: [P.OPD.QUEUE_VIEW],
    showWhenStatusBlocked: true,
    // A token manager opens a waiting patient too: opening calls and starts them first.
    statusAllowed: (status, permissions) =>
      nextOpenVisitStep(status, permissions.canManageToken) !== "blocked",
  },
  {
    activatesAfter: ENCOUNTER_CREATED,
    allowedStatuses: WAITING,
    disabledStatusReason: "Patient must be waiting before call",
    id: "call_patient",
    label: "Call patient",
    permitted: (permissions) => permissions.canManageToken,
    requiredPermissions: [P.OPD.TOKEN_MANAGE],
  },
  {
    activatesAfter: ENCOUNTER_CREATED,
    allowedStatuses: CALLED,
    disabledStatusReason: "Call patient before starting consultation",
    id: "start_consultation",
    label: "Start consultation",
    permitted: (permissions) => permissions.canManageToken,
    requiredPermissions: [P.OPD.TOKEN_MANAGE],
  },
  {
    activatesAfter: ENCOUNTER_CREATED,
    allowedStatuses: COMPLETABLE,
    disabledStatusReason: "Start consultation before completing visit",
    id: "complete_visit",
    label: "Complete",
    permitted: (permissions) => permissions.canManageToken,
    requiredPermissions: [P.OPD.TOKEN_MANAGE],
  },
  {
    activatesAfter: ENCOUNTER_CREATED,
    allowedStatuses: CALLABLE,
    disabledStatusReason: "Only waiting or called patients can be marked no-show",
    id: "mark_no_show",
    label: "No show",
    permitted: (permissions) => permissions.canManageToken,
    requiredPermissions: [P.OPD.TOKEN_MANAGE],
  },
];

function permissionDisabledReason(action: OpdQueueRowActionDefinition): string {
  if (action.permissionMode === "any") {
    return `Requires one of ${action.requiredPermissions.join(" / ")}`;
  }
  return `Requires ${action.requiredPermissions.join(" + ")}`;
}

function statusMatches(status: string, allowedStatuses: readonly QueueStatus[]): boolean {
  return allowedStatuses.some((allowedStatus) => allowedStatus === status);
}

export function resolveOpdQueueRowActions(
  row: Pick<QueueEntry, "status">,
  permissions: OpdQueueRowActionPermissions,
): readonly ResolvedOpdQueueRowAction[] {
  return OPD_QUEUE_ROW_ACTIONS.map((action) => {
    const hasPermission = action.permitted(permissions);
    const hasRequiredStatus = action.statusAllowed
      ? action.statusAllowed(row.status, permissions)
      : statusMatches(row.status, action.allowedStatuses);
    const enabled = hasPermission && hasRequiredStatus;
    const visible = hasPermission && (hasRequiredStatus || action.showWhenStatusBlocked === true);
    const disabledReasonText = !hasPermission
      ? permissionDisabledReason(action)
      : hasRequiredStatus
        ? null
        : action.disabledStatusReason;

    return {
      activatesAfter: action.activatesAfter,
      allowedStatuses: action.allowedStatuses,
      disabledReasonText,
      disabledStatusReason: action.disabledStatusReason,
      enabled,
      id: action.id,
      label: action.label,
      permissionMode: action.permissionMode,
      requiredPermissions: action.requiredPermissions,
      showWhenStatusBlocked: action.showWhenStatusBlocked,
      visible,
    };
  });
}

/**
 * What to warn about before finishing (never a block), from data the visit page
 * already holds. `undefined` is a read that did not answer: unchecked, not "none".
 */
export function finishVisitWarnings(
  diagnoses: readonly Diagnosis[] | undefined,
  prescriptions: readonly PrescriptionWithItems[] | undefined,
): string[] {
  return [
    diagnoses === undefined && "Diagnoses could not be checked",
    diagnoses?.length === 0 && "No diagnosis recorded",
    prescriptions?.some((rx) => !rx.prescription.is_signed) && "Prescription not signed",
  ].filter((warning): warning is string => typeof warning === "string");
}

/**
 * The row "Finish visit" closes: the completable row the current doctor holds
 * (a cross-consult closes only their opinion), else the visit's primary row.
 */
export function finishableQueueRow(
  rows: readonly QueueEntry[],
  encounterId: string,
  userId: string | undefined,
): QueueEntry | null {
  const open = rows.filter(
    (r) => r.encounter_id === encounterId && statusMatches(r.status, COMPLETABLE),
  );
  return open.find((r) => r.doctor_id === userId) ?? open.find((r) => r.kind === "primary") ?? null;
}
