import { Select } from "@mantine/core";
import type { OpdQueueVisitFormInput } from "@medbrains/schemas";
import { useQuery } from "@tanstack/react-query";
import { type Control, Controller } from "react-hook-form";
import { Badge } from "@/components/ui";
import { opdService } from "@/services/opd.service";

/** Clinical facility types matching `CANDIDATE_CLINICAL_FACILITY_TYPES` in `medbrains-opd`. */
const CLINICAL_FACILITY_TYPES = new Set(
  "main_hospital ayush_hospital dialysis_center trauma_center burn_center rehabilitation_center palliative_care psychiatric_hospital eye_hospital maternity_hospital pediatric_hospital cancer_center cardiac_center neuro_center ortho_center day_care_center diagnostic_center telemedicine_hub community_health_center primary_health_center sub_center urban_health_center mobile_health_unit".split(
    " ",
  ),
);

/** Active clinical facilities that can host OPD encounters; surfaces lookup errors instead of empty fallback (MB-205). */
export function useOpdFacilityOptions() {
  const { data, isError } = useQuery({
    queryKey: ["setup-facilities"],
    queryFn: () => opdService.listFacilities(),
    staleTime: 600_000,
  });

  const facilities = data ? data : [];
  const nameById = new Map(facilities.map((f) => [f.id, f.name]));
  const options = facilities
    .filter(
      (f) => f.is_active && f.status === "active" && CLINICAL_FACILITY_TYPES.has(f.facility_type),
    )
    .map((f) => ({ value: f.id, label: f.name }));

  const unavailable = isError
    ? "Facilities could not be loaded. Reload the page to try again."
    : undefined;
  return { options, nameById, unavailable };
}

/** Formats an encounter's recorded facility name, or "Facility not recorded" when absent (MB-205). */
export function formatEncounterFacilityLabel(
  facilityId: string | null | undefined,
  nameById: ReadonlyMap<string, string>,
): string {
  return (facilityId && nameById.get(facilityId)) || "Facility not recorded";
}

/** Renders the OPD facility picker for multi-facility tenants while exempting emergency visits (MB-205). */
export function VisitFacilityField(props: {
  control: Control<OpdQueueVisitFormInput>;
  visitType: OpdQueueVisitFormInput["visit_type"];
  options: { value: string; label: string }[];
  unavailable: string | undefined;
  error: string | undefined;
}) {
  if (props.visitType === "emergency" || (props.options.length <= 1 && !props.unavailable)) {
    return null;
  }
  return (
    <Controller
      control={props.control}
      name="facility_id"
      render={({ field }) => (
        <Select
          label="Facility"
          placeholder="Select facility"
          data={props.options}
          value={field.value ?? null}
          onChange={(value) => field.onChange(value || null)}
          error={props.error ?? props.unavailable}
          searchable
          clearable
        />
      )}
    />
  );
}

/** Displays the facility recorded on an encounter, or "Facility not recorded" if unset (MB-205). */
export function EncounterFacilityBadge({ facilityId }: { facilityId: string | null | undefined }) {
  const { nameById } = useOpdFacilityOptions();
  return (
    <Badge tone="neutral" size="sm">
      {formatEncounterFacilityLabel(facilityId, nameById)}
    </Badge>
  );
}
