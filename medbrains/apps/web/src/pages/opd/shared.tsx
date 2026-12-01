// Shared OPD helpers — pure queue/appointment status + visit-type display formatters
// (label/tone/shape/icon) extracted from opd.tsx so queue cells and the appointments
// panel can be split into their own files without a cycle.

import type { AppointmentWithPatient, FieldAccessLevel, QueueEntry } from "@medbrains/types";
import { fieldAccessText } from "@medbrains/utils";
import { IconCheck, IconClock, IconPhone, IconStethoscope, IconUserOff } from "@tabler/icons-react";
import type { useTranslation } from "react-i18next";
import type { OperationalSignalShape, OperationalSignalTone } from "@/components";
import { todayDateString } from "@/lib/date-utils";
import { formatTime as formatSlotTime } from "../appointments/shared";

export type OpdTranslate = ReturnType<typeof useTranslation>["t"];

export function humanizeWorkflowValue(value: string): string {
  return value.replace(/_/g, " ");
}

/** The `close_reason` a visit carries when OPD closed it on its own (`auto_close`). */
export const AUTO_CLOSE_REASON = "auto_inactivity";
/** The `close_reason` of a visit nobody called, closed when its day ended (`unseen_close`). */
export const UNSEEN_CLOSE_REASON = "unseen_day_end";

/**
 * A queue row's status in words. A visit OPD closed on its own reads "Closed
 * automatically", not "Completed": nobody pressed complete, and the doctor
 * looking back at the day should see that. A visit nobody called, closed when
 * its day ended, reads "Auto-closed — not seen": no consultation is on record.
 */
export function queueStatusLabel(
  t: OpdTranslate,
  status: string,
  closeReason?: string | null,
): string {
  if (status === "completed" && closeReason === AUTO_CLOSE_REASON) {
    return t("queueStatus.closedAutomatically", { defaultValue: "Closed automatically" });
  }
  if (closeReason === UNSEEN_CLOSE_REASON) {
    return t("queueStatus.closedUnseen", { defaultValue: "Auto-closed — not seen" });
  }
  return t(`queueStatus.${status}`, { defaultValue: humanizeWorkflowValue(status) });
}

/** A visit's status for the timeline: says when OPD closed it on its own, seen or not. */
export function visitStatusWord(visit: { status: string; close_reason: string | null }): string {
  if (visit.close_reason === UNSEEN_CLOSE_REASON) return "auto-closed, not seen";
  return visit.close_reason === AUTO_CLOSE_REASON ? "closed automatically" : visit.status;
}

export function queueStatusTone(status: string): OperationalSignalTone {
  switch (status) {
    case "completed":
      return "ready";
    case "no_show":
      return "risk";
    case "called":
    case "in_consultation":
      return "active";
    case "waiting":
      return "blocked";
    default:
      return "neutral";
  }
}

export function queueStatusShape(status: string): OperationalSignalShape {
  switch (status) {
    case "called":
    case "in_consultation":
    case "no_show":
      return "diamond";
    case "waiting":
      return "token";
    default:
      return "pill";
  }
}

export function queueStatusIcon(status: string) {
  switch (status) {
    case "waiting":
      return IconClock;
    case "called":
      return IconPhone;
    case "in_consultation":
      return IconStethoscope;
    case "completed":
      return IconCheck;
    case "no_show":
      return IconUserOff;
    default:
      return undefined;
  }
}

export function appointmentStatusLabel(t: OpdTranslate, status: string): string {
  return t(`appointmentStatus.${status}`, { defaultValue: humanizeWorkflowValue(status) });
}

export function appointmentStatusTone(status: string): OperationalSignalTone {
  switch (status) {
    case "completed":
      return "ready";
    case "cancelled":
    case "no_show":
      return "risk";
    case "checked_in":
    case "in_consultation":
      return "active";
    case "scheduled":
    case "confirmed":
      return "blocked";
    default:
      return "neutral";
  }
}

export function appointmentStatusShape(status: string): OperationalSignalShape {
  switch (status) {
    case "checked_in":
    case "in_consultation":
    case "cancelled":
    case "no_show":
      return "diamond";
    case "scheduled":
    case "confirmed":
      return "token";
    default:
      return "pill";
  }
}

export function appointmentTypeLabel(t: OpdTranslate, appointmentType: string): string {
  return t(`appointmentType.${appointmentType}`, {
    defaultValue: humanizeWorkflowValue(appointmentType),
  });
}

export function queueVisitTypeLabel(t: OpdTranslate, visitType: string): string {
  return t(`queueVisitType.${visitType}`, { defaultValue: humanizeWorkflowValue(visitType) });
}

export function queueVisitTypeTone(visitType: string): OperationalSignalTone {
  switch (visitType) {
    case "emergency":
      return "risk";
    case "camp":
    case "referral":
      return "active";
    case "booked":
    case "follow_up":
      return "blocked";
    default:
      return "neutral";
  }
}

export function queueVisitTypeShape(visitType: string): OperationalSignalShape {
  switch (visitType) {
    case "emergency":
    case "referral":
      return "diamond";
    case "booked":
    case "follow_up":
    case "camp":
      return "token";
    default:
      return "pill";
  }
}

export function todayIsoDate(): string {
  return todayDateString();
}

export function appointmentVisitType(
  appointmentType: AppointmentWithPatient["appointment_type"],
): string {
  return appointmentType === "follow_up" ? "follow_up" : "booked";
}

export function appointmentSlotLabel(
  appointment: {
    appointment_date?: string | null;
    slot_start?: string | null;
    slot_end?: string | null;
    appointment_slot_start?: string | null;
    appointment_slot_end?: string | null;
  },
  noSlotLabel = "No slot",
): string {
  const start = appointment.slot_start ?? appointment.appointment_slot_start;
  const end = appointment.slot_end ?? appointment.appointment_slot_end;
  // Slots are wall-clock times in the hospital's day, stored as "11:30:00";
  // the desk reads them the way the appointments page prints them.
  return start && end
    ? `${formatSlotTime(start)} - ${formatSlotTime(end)}`
    : (appointment.appointment_date ?? noSlotLabel);
}

export function formatQueueToken(tokenNumber: number): string {
  return `T${String(tokenNumber).padStart(3, "0")}`;
}

/**
 * The number this patient is actually called by.
 *
 * Two numbering schemes exist for one patient. `opd_queues.token_number` is an
 * integer from a per-tenant sequence that never resets by date -- it had
 * climbed past 400 while the boards were calling T-001 -- and `tokens.number`
 * is the code the token console, every board and the patient's own slip show,
 * held stable across the whole visit.
 *
 * Prefer the token. When there is none, show the legacy integer *and say so*:
 * a queue row without a token is a patient sitting in this queue and appearing
 * on no board, which is a defect the desk needs to see rather than a number
 * that looks as trustworthy as its neighbours.
 */
export function queueTokenLabel(entry: {
  token_code?: string | null;
  token_number: number;
}): string {
  return entry.token_code ?? `${formatQueueToken(entry.token_number)} (no token)`;
}

/** The words shown when a queue entry's name or UHID is withheld and the caller gives none. */
const DEFAULT_IDENTITY_FALLBACK = { patient: "Patient", uhid: "No UHID" } as const;

/** A queue entry's name, token and UHID as this viewer may see them, with `fallback` words. */
export function protectedOpdQueueIdentity(
  entry: QueueEntry,
  access: { name: FieldAccessLevel; uhid: FieldAccessLevel },
  fallback: { patient: string; uhid: string } = DEFAULT_IDENTITY_FALLBACK,
): { name: string; token: string; uhid: string } {
  const name = fieldAccessText(access.name, entry.patient_name, "name");
  const uhid = fieldAccessText(access.uhid, entry.uhid, "identifier");

  return {
    name: name === "—" ? fallback.patient : name,
    // The number the patient was given, not the legacy queue integer: the
    // vitals screen read "T019" to a nurse while the slip and board said R-037.
    token: queueTokenLabel(entry),
    uhid: uhid === "—" ? fallback.uhid : uhid,
  };
}
