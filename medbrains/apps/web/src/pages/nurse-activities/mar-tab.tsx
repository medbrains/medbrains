// IPD MarTab — split from nurse-activities.tsx (pure move).

import { Stack } from "@mantine/core";
import { NursingShiftBrainPanel } from "@/components/Clinical/NursingShiftBrainPanel";
import { MedicationRound } from "@/components/Nurse/MedicationRound";

/** Nurse Activities MAR tab pairing the unified Shift Brain timeline with the Medication Round. */
export function MarTab({ patientId }: { patientId: string }) {
  return (
    <Stack gap="md">
      <NursingShiftBrainPanel />
      <MedicationRound patientId={patientId || undefined} />
    </Stack>
  );
}
