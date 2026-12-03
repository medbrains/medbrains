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
