import type { OpdQueueVisitFormInput, OpdVisitTypeFormValue } from "@medbrains/schemas";
import { optionalTextFromFormValue } from "@medbrains/schemas";
import type { CreateEncounterRequest, CreateEncounterResponse } from "@medbrains/types";

type VisitTypeOption = {
  value: OpdVisitTypeFormValue;
  label: string;
};

/** Selectable OPD visit types shown on the queue check-in form. */
export const OPD_VISIT_TYPE_OPTIONS: VisitTypeOption[] = [
  { value: "walk_in", label: "Walk-in" },
  { value: "booked", label: "Booked appointment" },
  { value: "follow_up", label: "Follow-up" },
  { value: "referral", label: "Referral" },
  { value: "emergency", label: "Emergency walk-in" },
  { value: "camp", label: "Camp / outreach" },
];

/** Initial values for starting a new OPD visit from the queue form. */
export const DEFAULT_OPD_QUEUE_VISIT_FORM_VALUES: OpdQueueVisitFormInput = {
  patient_id: "",
  department_id: null,
  facility_id: null,
  doctor_id: null,
  visit_type: "walk_in",
  camp_id: null,
  chief_complaint: "",
  notes: "",
};

/** Maps OPD queue check-in form values to the create-encounter API payload. */
export function toCreateEncounterRequest(values: OpdQueueVisitFormInput): CreateEncounterRequest {
  const facilityId =
    values.visit_type === "emergency"
      ? undefined
      : optionalTextFromFormValue(values.facility_id ?? "");
  return {
    patient_id: values.patient_id.trim(),
    department_id: values.department_id ?? "",
    facility_id: facilityId,
    doctor_id: optionalTextFromFormValue(values.doctor_id ?? ""),
    visit_type: values.visit_type,
    camp_id: optionalTextFromFormValue(values.camp_id ?? ""),
    chief_complaint: optionalTextFromFormValue(values.chief_complaint),
    notes: optionalTextFromFormValue(values.notes),
  };
}

/** Builds the `opd.encounter.created` clinical event payload from a created visit response. */
export function toEncounterCreatedEvent(result: CreateEncounterResponse) {
  return {
    encounter_id: result.encounter.id,
    patient_id: result.encounter.patient_id,
    department_id: result.encounter.department_id,
    doctor_id: result.encounter.doctor_id,
    queue_entry_id: result.queue.id,
    token_number: result.queue.token_number,
    visit_type: result.encounter.visit_type,
  };
}
