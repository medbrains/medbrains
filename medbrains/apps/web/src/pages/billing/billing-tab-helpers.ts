import type {
  BillingAdvanceAdjustmentFormInput,
  BillingAdvanceFormInput,
  BillingAdvanceRefundFormInput,
  BillingCreditPatientFormInput,
  BillingInsuranceClaimFormInput,
  BillingTpaRateCardFormInput,
} from "@medbrains/schemas";
import type { CreateInstallmentRequest } from "@medbrains/types";
import type { BadgeTone } from "@/components/ui";

export const CREDIT_PATIENT_DEFAULTS: BillingCreditPatientFormInput = {
  patient_id: "",
  credit_limit: 0,
  notes: "",
  status: "",
};

/** Maps a statusColor token string to a semantic BadgeTone. */
export function colorToBadgeTone(color: string | null | undefined): BadgeTone {
  switch (color) {
    case "primary":
      return "primary";
    case "info":
    case "blue":
      return "info";
    case "warning":
    case "orange":
    case "yellow":
      return "warning";
    case "teal":
    case "green":
    case "success":
      return "success";
    case "danger":
    case "red":
      return "danger";
    case "violet":
    case "grape":
    case "rose":
    case "cinnabar":
      return "accent";
    default:
      return "neutral";
  }
}

export const INSURANCE_CLAIM_DEFAULTS: BillingInsuranceClaimFormInput = {
  invoice_id: "",
  patient_id: "",
  insurance_provider: "",
  policy_number: "",
  claim_type: "cashless",
  pre_auth_amount: "",
  scheme_type: "",
  tpa_name: "",
  co_pay_percent: "",
  deductible_amount: "",
  member_id: "",
  scheme_card_number: "",
  notes: "",
};

export const TPA_RATE_CARD_DEFAULTS: BillingTpaRateCardFormInput = {
  tpa_name: "",
  insurance_provider: "",
  scheme_type: "",
  rate_plan_id: "",
  valid_from: "",
  valid_to: "",
  is_active: true,
};

export const ADVANCE_DEFAULTS: BillingAdvanceFormInput = {
  patient_id: "",
  encounter_id: "",
  amount: 0,
  payment_mode: "cash",
  reference_number: "",
  purpose: "general",
  notes: "",
};

export const ADJUSTMENT_DEFAULTS: BillingAdvanceAdjustmentFormInput = {
  invoice_id: "",
  amount: 0,
  notes: "",
};

export const ADVANCE_REFUND_DEFAULTS: BillingAdvanceRefundFormInput = {
  amount: 0,
  reason: "",
  mode: "cash",
  reference_number: "",
};

/** Normalizes numeric fields before posting a new installment plan. */
export function normalizeInstallment(d: CreateInstallmentRequest): CreateInstallmentRequest {
  return {
    ...d,
    invoice_id: d.invoice_id.trim(),
    installment_count: Number(d.installment_count) || 3,
    interest_rate: Number(d.interest_rate) || 0,
    penalty_rate: Number(d.penalty_rate) || 0,
  };
}

/** Slices a flat list for client-side DataTable pagination (1-based page). */
export function paginateSlice<T>(items: readonly T[], page: number, perPage = 20): T[] {
  const start = Math.max(0, (page - 1) * perPage);
  return items.slice(start, start + perPage);
}
