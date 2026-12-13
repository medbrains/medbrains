import { IconUser } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { z } from "zod";
import type { SpotlightEntry } from "@/components/SpotlightProvider";
import { usePacedQueryValue } from "@/hooks/usePacedQueryValue";
import { patientsService } from "@/services/patients.service";

const MIN_QUERY_LEN = 2;
const MAX_SPOTLIGHT_PATIENTS = 5;

const spotlightPatientListSchema = z.object({
  patients: z.array(
    z.object({
      id: z.string(),
      uhid: z.string(),
      first_name: z
        .string()
        .nullish()
        .transform((v) => v ?? ""),
      last_name: z
        .string()
        .nullish()
        .transform((v) => v ?? ""),
      phone: z
        .string()
        .nullish()
        .transform((v) => v ?? ""),
    }),
  ),
});

/** Minimal patient fields required to render a Spotlight command entry. */
export interface SpotlightPatientSummary {
  id: string;
  uhid: string;
  first_name: string;
  last_name: string;
  phone?: string;
}

/** Format bounded patient records into Spotlight entries linking directly to `/patients/:id`. */
export function formatPatientSpotlightEntries(
  patients: readonly SpotlightPatientSummary[],
): SpotlightEntry[] {
  return patients.slice(0, MAX_SPOTLIGHT_PATIENTS).map((patient) => {
    const fullName = [patient.first_name, patient.last_name].filter(Boolean).join(" ").trim();
    const label = fullName || patient.uhid;
    const details = [patient.uhid, patient.phone].filter(Boolean).join(" · ");
    return {
      id: `patient-${patient.id}`,
      label,
      description: details || "Patient record",
      path: `/patients/${patient.id}`,
      icon: <IconUser size={20} stroke={1.5} />,
      group: "Patients",
      keywords: [patient.uhid, patient.phone ?? ""].filter(Boolean),
    };
  });
}

/** Return shape for live permission-gated patient lookup inside the global command spotlight. */
export interface SpotlightPatientsState {
  entries: SpotlightEntry[];
  isFetching: boolean;
  isError: boolean;
}

/** Debounced, permission-gated live patient search for `Cmd+K` Spotlight (bounded to 5 hits). */
export function useSpotlightPatients(query: string, enabled: boolean): SpotlightPatientsState {
  const trimmedQuery = query.trim();
  const pacedTerm = usePacedQueryValue(trimmedQuery, 200);
  const shouldFetch = enabled && pacedTerm.length >= MIN_QUERY_LEN;
  const isCurrent = shouldFetch && trimmedQuery === pacedTerm;

  const { data, isFetching, isError } = useQuery({
    queryKey: ["spotlight", "patients", pacedTerm],
    queryFn: async () => {
      const response = await patientsService.listPatients({
        search: pacedTerm,
        per_page: MAX_SPOTLIGHT_PATIENTS,
      });
      return spotlightPatientListSchema.parse(response);
    },
    enabled: shouldFetch,
    staleTime: 15_000,
    gcTime: 30_000,
    retry: false,
  });

  const entries = useMemo(
    () => (isCurrent && data ? formatPatientSpotlightEntries(data.patients) : []),
    [isCurrent, data],
  );

  return { entries, isFetching: isCurrent && isFetching, isError: isCurrent && isError };
}
