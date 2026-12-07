import { InputBase } from "@mantine/core";
import { useHasPermission } from "@medbrains/stores";
import { P, PATIENT_NAME_FIELD_ACCESS_KEYS, PATIENT_UHID_FIELD_ACCESS_KEY } from "@medbrains/types";
import { fieldAccessText } from "@medbrains/utils";
import { IconLock } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { lookupsService } from "@/services/lookups.service";
import { useProtectedFieldAccess } from "./PermissionedFieldValue";

interface LockedEntityInputProps {
  label: string;
  value: string;
  required?: boolean;
  size?: string;
  error?: string;
}

/** Read-only locked input rendered when a picker is already scoped to a patient or visit. */
export function LockedEntityInput({
  label,
  value,
  required,
  size = "sm",
  error,
}: LockedEntityInputProps) {
  return (
    <InputBase
      label={label}
      required={required}
      size={size}
      error={error}
      variant="filled"
      readOnly
      leftSection={<IconLock size={16} />}
      value={value}
    />
  );
}

/**
 * Resolve permissioned patient display formatting and auto-load the label for a
 * pre-filled patient ID when the caller omitted `selectedDisplay`. Gated strictly
 * on `patients.view` (what `GET /api/patients/:id` requires) and computes a safe
 * `lockedLabel` fallback instead of sticking on a loading placeholder.
 */
export function usePatientPickerDisplay(value: string, explicitDisplay: string | undefined) {
  const patientNameAccess = useProtectedFieldAccess(undefined, PATIENT_NAME_FIELD_ACCESS_KEYS);
  const uhidAccess = useProtectedFieldAccess(PATIENT_UHID_FIELD_ACCESS_KEY);
  const canViewPatient = useHasPermission(P.PATIENTS.VIEW);
  const enabled = Boolean(value) && !explicitDisplay && canViewPatient;
  const { data, isPending } = useQuery({
    queryKey: ["patient-picker-selected", value],
    queryFn: () => lookupsService.getPatient(value),
    enabled,
    staleTime: 60_000,
    retry: false,
  });
  /** Format a patient record as permissioned `Name (UHID)` text. */
  const patientDisplay = (patient: { first_name: string; last_name: string; uhid: string }) =>
    `${fieldAccessText(patientNameAccess, `${patient.first_name} ${patient.last_name}`.trim(), "name") || "Patient"} (${fieldAccessText(uhidAccess, patient.uhid, "identifier")})`;
  const resolvedDisplay = explicitDisplay || (value && data ? patientDisplay(data) : undefined);
  const lockedLabel =
    resolvedDisplay ?? (enabled && isPending ? "Loading patient…" : "Selected patient");
  return { patientNameAccess, uhidAccess, patientDisplay, resolvedDisplay, lockedLabel };
}
