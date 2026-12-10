import {
  type AiDischargeSummaryDraft,
  type AiOpdVisitBrief,
  type AiUrExtraction,
  aiApi,
} from "@medbrains/api/modules/ai";

export type { AiDischargeSummaryDraft, AiOpdVisitBrief, AiUrExtraction };

/** Frontend service boundary for non-intrusive clinical AI draft & brief calls. */
export const aiClinicalService = {
  draftDischargeSummary: (admissionId: string) => aiApi.draftDischargeSummary(admissionId),
  getOpdVisitBrief: (patientId: string) => aiApi.getOpdVisitBrief(patientId),
  extractUrReview: (reviewId: string) => aiApi.extractUrReview(reviewId),
};
