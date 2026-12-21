import type { BedDashboardRow } from "@medbrains/types";

/** Quick filter chips shown on the IPD Ward Board toolbar. */
export const WARD_BOARD_QUICK_STATUSES = [
  { value: null, label: "All beds" },
  { value: "occupied", label: "Occupied" },
  { value: "vacant_clean", label: "Ready" },
  { value: "vacant_dirty", label: "Cleaning" },
  { value: "reserved", label: "Reserved" },
  { value: "blocked", label: "Blocked" },
] as const;

/** Filters ward board rows client-side by patient name, UHID, bed name, or ward name. */
export function filterBedDashboardRows(
  beds: readonly BedDashboardRow[],
  search: string,
): BedDashboardRow[] {
  const needle = search.trim().toLowerCase();
  if (!needle) return [...beds];
  return beds.filter((bed) => {
    const haystack = [
      bed.bed_name,
      bed.ward_name,
      bed.bed_type_name,
      bed.patient_name,
      bed.patient_uhid,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return haystack.includes(needle);
  });
}
