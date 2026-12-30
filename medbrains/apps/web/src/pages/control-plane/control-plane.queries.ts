/** TanStack Query mutation hooks for the Control Plane Console. */
import type {
  InfraEstimateRequest,
  IntakeProfile,
  PriceCatalog,
  QuoteRequest,
  SopChecklist,
  StepStatus,
} from "@medbrains/api/modules/control-plane";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  calculatePricingQuote,
  estimateInfrastructure,
  evaluateIntake,
  getCapabilities,
  transitionSopStep,
  verifyHybridLease,
} from "./control-plane.service";

/** Query hook loading Control Plane studio capabilities and PQ lease metadata. */
export function useControlPlaneCapabilitiesQuery(enabled = true) {
  return useQuery({
    queryKey: ["control-plane", "capabilities"] as const,
    queryFn: getCapabilities,
    enabled,
  });
}

/** Mutation hook for evaluating preliminary hospital intake answers. */
export function useEvaluateIntakeMutation() {
  return useMutation({
    mutationFn: (profile: IntakeProfile) => evaluateIntake(profile),
  });
}

/** Mutation hook for verifying or waiving a single SOP checklist step. */
export function useTransitionSopMutation() {
  return useMutation({
    mutationFn: (vars: { checklist: SopChecklist; stepId: string; newStatus: StepStatus }) =>
      transitionSopStep(vars.checklist, vars.stepId, vars.newStatus),
  });
}

/** Mutation hook for computing a 4-axis subscription quote. */
export function useCalculateQuoteMutation() {
  return useMutation({
    mutationFn: (vars: { catalog: PriceCatalog; request: QuoteRequest }) =>
      calculatePricingQuote(vars.catalog, vars.request),
  });
}

/** Mutation hook for comparing live official cloud & bare-metal infrastructure prices. */
export function useEstimateInfraMutation() {
  return useMutation({
    mutationFn: (req: InfraEstimateRequest) => estimateInfrastructure(req),
  });
}

/** Mutation hook for verifying a post-quantum hybrid `.mblease` envelope. */
export function useVerifyLeaseMutation() {
  return useMutation({
    mutationFn: (vars: Parameters<typeof verifyHybridLease>[0]) => verifyHybridLease(vars),
  });
}
