/** The `/ai` API area. Moved from `client.ts`; one module per first path segment. */

import type {
  AiAggregatePatient,
  AiConversationMessage,
  AiConversationSummary,
} from "../client.js";
import { getCsrfToken, nativeAccessToken, nativeClientName, request } from "../client.js";
import { getApiBase } from "../config.js";

/** Structured AI draft for an IPD discharge summary (review before saving). */
export interface AiDischargeSummaryDraft {
  final_diagnosis: string;
  condition_at_discharge: string;
  course_in_hospital: string;
  treatment_given: string;
  investigation_summary: string;
  follow_up_instructions: string;
  dietary_advice: string;
  activity_restrictions: string;
  warning_signs: string;
  missing_items: string[];
}

/** Structured 15-second OPD pre-visit clinical brief. */
export interface AiOpdVisitBrief {
  headline: string;
  bullets: string[];
  watch_outs: string[];
  restricted_entries_not_shown: number;
}

/** Structured Utilization Review clinical necessity extraction. */
export interface AiUrExtraction {
  clinical_summary: string;
  recommended_action: string;
  severity_factors: string[];
  intensity_factors: string[];
}

/** Request payload for AI TPA pre-authorisation scrubber (`MB-258`). */
export interface AiTpaPreauthScrubRequest {
  patient_id?: string;
  diagnosis_summary: string;
  icd10_codes: string[];
  proposed_procedure: string;
  room_category?: string;
  policy_room_rent_cap_per_day?: number;
  selected_room_rate_per_day?: number;
  attached_documents: string[];
  hours_since_admission_or_request?: number;
  clinical_notes?: string;
}

/** Structured pre-authorisation readiness report returned by `/api/ai/tpa-preauth-scrub`. */
export interface AiPreauthScrubReport {
  readiness_score: number;
  risk_level: "low" | "medium" | "high" | string;
  missing_checklist_items: string[];
  room_rent_risk: string | null;
  irdai_sla_warning: string | null;
  medical_necessity_gaps: string[];
  suggested_justification: string;
  used_fallback: boolean;
}

/** One performed inpatient clinical event for AI leakage reconciliation (`MB-259`). */
export interface AiClinicalChargeEvent {
  category: string;
  description: string;
  quantity: number;
  performed_at?: string;
}

/** Request payload for `/api/ai/ipd-leakage-audit` (`MB-259`). */
export interface AiIpdLeakageAuditRequest {
  admission_id: string;
  performed_events?: AiClinicalChargeEvent[];
  billed_items?: string[];
}

/** One potentially unbilled inpatient clinical event flagged for review (`MB-259`). */
export interface AiUnbilledLeakageItem {
  category: string;
  description: string;
  evidence: string;
  suggested_action: string;
  confidence: string;
}

/** Structured IPD pre-discharge revenue leakage report (`MB-259`). */
export interface AiIpdLeakageAuditReport {
  admission_id: string;
  flagged_items: AiUnbilledLeakageItem[];
  summary: string;
  total_checked_events: number;
  used_fallback: boolean;
}

/** Request payload for `/api/ai/radiology-draft` (`MB-260`). */
export interface AiRadiologyDraftRequest {
  patient_id?: string;
  modality: string;
  body_part: string;
  clinical_indication?: string;
  is_obstetric: boolean;
  findings_bullets: string[];
}

/** Structured radiology Findings + Impression draft with PC-PNDT metadata (`MB-260`). */
export interface AiRadiologyDraftResponse {
  findings: string;
  impression: string;
  recommendations: string;
  pcpndt_declaration: string | null;
  pcpndt_redacted_terms: string[];
  used_fallback: boolean;
}

export const aiApi = {
  // AI copilot — streaming chat (SSE). Returns the raw Response so the caller
  // reads the event stream; auth/CSRF/base-URL match `request`, but SSE isn't
  // JSON so it can't use the typed helper.
  chatStream: (
    body: { message: string; conversation_id?: string; context?: unknown },
    signal?: AbortSignal,
  ): Promise<Response> => {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (nativeClientName) {
      headers["X-MedBrains-Client"] = nativeClientName;
    }
    if (nativeAccessToken) {
      headers.Authorization = `Bearer ${nativeAccessToken}`;
    }
    const csrf = getCsrfToken();
    if (csrf) {
      headers["X-CSRF-Token"] = csrf;
    }
    return fetch(`${getApiBase()}/ai/chat`, {
      method: "POST",
      headers,
      credentials: "include",
      body: JSON.stringify(body),
      signal,
    });
  },
  // Proactive whispers — a long-lived SSE of critical alerts. Raw Response so
  // the caller reads the event stream (GET → no CSRF needed).
  whisperStream: (signal?: AbortSignal): Promise<Response> => {
    const headers: Record<string, string> = {};
    if (nativeClientName) {
      headers["X-MedBrains-Client"] = nativeClientName;
    }
    if (nativeAccessToken) {
      headers.Authorization = `Bearer ${nativeAccessToken}`;
    }
    return fetch(`${getApiBase()}/ai/whispers`, {
      method: "GET",
      headers,
      credentials: "include",
      signal,
    });
  },
  getAiStatus: () => request<{ enabled: boolean }>("/ai/status"),
  draftIntake: (body: { kind: "registration" | "vitals"; text: string }) =>
    request<{ kind: "registration" | "vitals"; draft: Record<string, unknown> }>(
      "/ai/intake-draft",
      { method: "POST", body: JSON.stringify(body) },
    ),
  listAiConversations: () => request<AiConversationSummary[]>("/ai/conversations"),
  aiAggregatePatients: (metric: string, params: { key: string; from: string; to: string }) =>
    request<AiAggregatePatient[]>(
      `/ai/aggregate/${metric}/patients?${new URLSearchParams(params)}`,
    ),
  getAiConversationMessages: (id: string) =>
    request<AiConversationMessage[]>(`/ai/conversations/${id}/messages`),
  aiReplayWidget: (messageId: string, index: number) =>
    request<Record<string, unknown>>(`/ai/messages/${messageId}/widgets/${index}`),
  draftDischargeSummary: (admissionId: string) =>
    request<AiDischargeSummaryDraft>(`/ai/ipd/admissions/${admissionId}/discharge-summary-draft`, {
      method: "POST",
    }),
  getOpdVisitBrief: (patientId: string) =>
    request<AiOpdVisitBrief>(`/ai/opd/patients/${patientId}/visit-brief`, {
      method: "POST",
    }),
  extractUrReview: (reviewId: string) =>
    request<AiUrExtraction>(`/ai/utilization-review/reviews/${reviewId}/extract`, {
      method: "POST",
    }),
  scrubTpaPreauth: (body: AiTpaPreauthScrubRequest) =>
    request<AiPreauthScrubReport>("/ai/tpa-preauth-scrub", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  auditIpdLeakage: (body: AiIpdLeakageAuditRequest) =>
    request<AiIpdLeakageAuditReport>("/ai/ipd-leakage-audit", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  draftRadiologyReport: (body: AiRadiologyDraftRequest) =>
    request<AiRadiologyDraftResponse>("/ai/radiology-draft", {
      method: "POST",
      body: JSON.stringify(body),
    }),
};
