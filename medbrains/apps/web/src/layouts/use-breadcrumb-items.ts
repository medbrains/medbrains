import { useFieldAccess } from "@medbrains/stores";
import type { FieldAccessLevel, Patient } from "@medbrains/types";
import { fieldAccessText } from "@medbrains/utils";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { buildPathLabels, NAV_GROUPS } from "@/config/navigation";
import { patientDetailService } from "@/services/patientDetail.service";

const UUID_SEGMENT_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** A crumb in the shell's trail. */
export interface BreadcrumbTrailItem {
  title: string;
  href: string;
}

/** What a record id in the path stands for, when nothing better is known. */
function routeObjectLabel(previousSegment: string | undefined, nextSegment: string | undefined) {
  if (previousSegment === "patients") return "Patient";
  if (previousSegment === "encounters") return "OPD Visit";
  if (previousSegment === "queue") return nextSegment === "vitals" ? "Queue Token" : "Queue";
  if (previousSegment === "camp") return "Camp";
  return "Record";
}

/** The stricter of two field classes, so a name half-withheld is withheld whole. */
function stricterAccess(a: FieldAccessLevel, b: FieldAccessLevel): FieldAccessLevel {
  if (a === "hidden" || b === "hidden") return "hidden";
  return a === "mask" || b === "mask" ? "mask" : a;
}

/**
 * "Name · UHID" for the patient a `/patients/{id}` path opens, read from the
 * record the page already fetched (this issues no fetch of its own, so it
 * needs no permission the page does not). Name and UHID go through their
 * field classes, as on the page; a hidden UHID is left out. Null until the
 * page has the record.
 */
function usePatientCrumb(patientId: string | undefined): string | null {
  // The page's own query function: an observer without one would leave the
  // shared query unable to refetch. `enabled: false` keeps this one from fetching.
  const { data } = useQuery<Patient>({
    queryKey: ["patient", patientId],
    queryFn: () => patientDetailService.getPatient(patientId ?? ""),
    enabled: false,
  });
  const nameAccess = stricterAccess(
    useFieldAccess("patients.first_name"),
    useFieldAccess("patients.last_name"),
  );
  const uhidAccess = useFieldAccess("patients.uhid");
  if (!data || data.id !== patientId) return null;
  const fullName = [data.first_name, data.last_name].filter(Boolean).join(" ");
  const name = fieldAccessText(nameAccess, fullName, "name");
  if (uhidAccess === "hidden") return name;
  return `${name} · ${fieldAccessText(uhidAccess, data.uhid, "identifier")}`;
}

/**
 * The shell's breadcrumb trail for a path: nav labels where the path is a
 * menu entry, the patient's name and UHID on a patient record (never the
 * route id, which read "P 1" or a UUID fragment), and a plain noun for other
 * record ids.
 */
export function useBreadcrumbItems(pathname: string): BreadcrumbTrailItem[] {
  const { t } = useTranslation("nav");
  const pathLabelMap = useMemo(() => buildPathLabels(NAV_GROUPS, t), [t]);
  const segments = pathname.split("/").filter(Boolean);
  const patientCrumb = usePatientCrumb(segments[0] === "patients" ? segments[1] : undefined);
  return segments.map((segment, index) => {
    const href = `/${segments.slice(0, index + 1).join("/")}`;
    const previous = segments[index - 1];
    const fallback = UUID_SEGMENT_PATTERN.test(segment)
      ? routeObjectLabel(previous, segments[index + 1])
      : segment.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    const isPatientId = index === 1 && previous === "patients" && patientCrumb !== null;
    return { title: pathLabelMap[href] ?? (isPatientId ? patientCrumb : fallback), href };
  });
}
