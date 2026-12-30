/** Service boundary for Control Plane onboarding, SOPs, quoting, and PQ leases. */
import {
  type ControlPlaneCapabilities,
  controlPlaneApi,
  type InfraEstimateRequest,
  type InfraEstimateResponse,
  type IntakeEvaluationResponse,
  type IntakeProfile,
  type LeaseVerifyResponse,
  type PriceCatalog,
  type PricingQuote,
  type QuoteRequest,
  type SignedLease,
  type SopChecklist,
  type SopTransitionResponse,
  type StepStatus,
} from "@medbrains/api/modules/control-plane";

/** Fetches Control Plane studio capabilities and PQ lease metadata. */
export function getCapabilities(): Promise<ControlPlaneCapabilities> {
  return controlPlaneApi.getControlPlaneCapabilities();
}

/** Evaluates a hospital intake profile and returns its setup blueprint and SOP DAG. */
export function evaluateIntake(profile: IntakeProfile): Promise<IntakeEvaluationResponse> {
  return controlPlaneApi.evaluateControlPlaneIntake(profile);
}

/** Transitions one SOP step with prerequisite and audit-field validation on the server. */
export function transitionSopStep(
  checklist: SopChecklist,
  stepId: string,
  newStatus: StepStatus,
): Promise<SopTransitionResponse> {
  return controlPlaneApi.transitionControlPlaneSop({
    checklist,
    step_id: stepId,
    new_status: newStatus,
  });
}

/** Calculates an itemized 4-axis commercial quote in integer minor currency units. */
export function calculatePricingQuote(
  catalog: PriceCatalog,
  request: QuoteRequest,
): Promise<PricingQuote> {
  return controlPlaneApi.calculateControlPlaneQuote({ catalog, request });
}

/** Compares live official cloud & bare-metal infrastructure prices across providers. */
export function estimateInfrastructure(body: InfraEstimateRequest): Promise<InfraEstimateResponse> {
  return controlPlaneApi.estimateControlPlaneInfra(body);
}

/** Verifies a post-quantum hybrid `.mblease` JSON envelope and watermarks. */
export function verifyHybridLease(body: {
  signed_lease: SignedLease;
  key_ver: number;
  ed25519_pub_b64: string;
  ml_dsa_65_pub_b64: string;
  watermark: {
    min_lease_seq: number;
    min_revocation_epoch: number;
    max_observed_unix: number;
  };
}): Promise<LeaseVerifyResponse> {
  return controlPlaneApi.verifyControlPlaneLease(body);
}
