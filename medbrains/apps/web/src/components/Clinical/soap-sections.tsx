import { IconBrain, IconClipboardList, IconEye, IconMessage } from "@tabler/icons-react";
import type { ReactNode } from "react";

export type SoapSectionKey = "chief_complaint" | "examination" | "history" | "plan";

export interface SoapSection {
  key: SoapSectionKey;
  letter: string;
  labelKey: string;
  fullLabelKey: string;
  color: string;
  icon: ReactNode;
  placeholderKey: string;
  formatHint: string;
  timelineEmpty: string;
}

/** The four parts of a SOAP note, in the order a doctor writes them. */
export const SOAP_SECTIONS: SoapSection[] = [
  {
    key: "chief_complaint",
    letter: "S",
    labelKey: "soap.subjective",
    fullLabelKey: "soap.chiefComplaint",
    color: "blue",
    icon: <IconMessage size={16} />,
    placeholderKey: "soap.placeholderSubjective",
    formatHint:
      "Date, time, provider, chief concern, HPI, ROS, PMH, current medicines, allergies, social and family history.",
    timelineEmpty: "No prior subjective note has been captured.",
  },
  {
    key: "examination",
    letter: "O",
    labelKey: "soap.objective",
    fullLabelKey: "soap.examination",
    color: "teal",
    icon: <IconEye size={16} />,
    placeholderKey: "soap.placeholderObjective",
    formatHint:
      "Vitals, general appearance, system examination, focused findings, reviewed labs and imaging.",
    timelineEmpty: "No prior objective note has been captured.",
  },
  {
    key: "history",
    letter: "A",
    labelKey: "soap.assessment",
    fullLabelKey: "soap.clinicalAssessment",
    color: "violet",
    icon: <IconBrain size={16} />,
    placeholderKey: "soap.placeholderAssessment",
    formatHint: "Clinical impression, problem list, diagnosis, differential, severity and risk.",
    timelineEmpty: "No prior assessment note has been captured.",
  },
  {
    key: "plan",
    letter: "P",
    labelKey: "soap.plan",
    fullLabelKey: "soap.treatmentPlan",
    color: "green",
    icon: <IconClipboardList size={16} />,
    placeholderKey: "soap.placeholderPlan",
    formatHint: "Labs, imaging, medications, patient education, safety advice and follow-up.",
    timelineEmpty: "No prior plan note has been captured.",
  },
];

/** What each SOAP part of a note holds, in the doctor's words, keyed by section code. */
const SOAP_HINTS: Record<string, string> = {
  subjective: "history, complaints",
  objective: "exam, vitals",
  assessment: "diagnosis",
  plan: "treatment, advice, follow-up",
};

/**
 * The heading a SOAP section is shown under: "Subjective (history,
 * complaints)", never a lone letter. A note type that names the section
 * itself (History and physical calls Subjective "History") keeps its title.
 */
export function soapHeading(code: string, title: string): string {
  const hint = SOAP_HINTS[code];
  return hint && title.toLowerCase() === code ? `${title} (${hint})` : title;
}
