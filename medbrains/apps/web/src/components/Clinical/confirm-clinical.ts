import { confirmDestructive } from "@/lib/confirm-destructive";

/** Confirmation guard before deleting a diagnosis from an encounter record. */
export function confirmDeleteDiagnosis(description: string, onConfirm: () => void): void {
  confirmDestructive({
    title: "Delete diagnosis?",
    message: `Remove "${description}" from this encounter's clinical record?`,
    confirmLabel: "Delete diagnosis",
    onConfirm,
  });
}

/** Confirmation guard before discharging an admitted inpatient. */
export function confirmDischargePatient(onConfirm: () => void): void {
  confirmDestructive({
    title: "Discharge patient?",
    message:
      "This marks the admission discharged and closes active ward care for this stay. Confirm the discharge type and summary are final.",
    confirmLabel: "Discharge patient",
    onConfirm,
  });
}
