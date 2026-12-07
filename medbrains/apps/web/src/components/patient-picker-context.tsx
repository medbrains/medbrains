import { InputBase } from "@mantine/core";
import { useHasPermission } from "@medbrains/stores";
import { P } from "@medbrains/types";
import { IconLock } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { lookupsService } from "@/services/lookups.service";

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
 * Auto-resolve display label for a pre-filled patient ID when the caller omitted
 * `selectedDisplay`, so pre-selected pickers show `Name (UHID)` instead of a blank box.
 */
export function useSelectedPatientLabel(
  value: string,
  explicitDisplay: string | undefined,
  format: (patient: { first_name: string; last_name: string; uhid: string }) => string,
): string | undefined {
  const canViewPatient = useHasPermission(P.PATIENTS.VIEW);
  const canListPatients = useHasPermission(P.PATIENTS.LIST);
  const canFindPatients = useHasPermission(P.PATIENTS.FIND);
  const canRead = canViewPatient || canListPatients || canFindPatients;
  const { data } = useQuery({
    queryKey: ["patient-picker-selected", value],
    queryFn: () => lookupsService.getPatient(value),
    enabled: Boolean(value) && !explicitDisplay && canRead,
    staleTime: 60_000,
  });
  if (explicitDisplay) return explicitDisplay;
  if (!value || !data) return undefined;
  return format(data);
}
