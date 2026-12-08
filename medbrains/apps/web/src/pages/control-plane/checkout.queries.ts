/** TanStack Query hooks for zero-friction Control Plane checkout & payment rails (CP-2b.3). */
import { paymentsApi } from "@medbrains/api/modules/payments";
import type { GenerateUpiQrRequest } from "@medbrains/types";
import { useMutation, useQuery } from "@tanstack/react-query";

/** Fetches configured online payment providers when the caller can take payments. */
export function usePaymentProvidersQuery(enabled: boolean) {
  return useQuery({
    queryKey: ["control-plane", "payment-providers"],
    queryFn: () => paymentsApi.listPaymentProviders(),
    enabled,
    staleTime: 60_000,
  });
}

/** Generates a live or VPA-backed UPI QR code for an INR subscription quote. */
export function useGenerateQuoteUpiQrMutation() {
  return useMutation({
    mutationFn: (req: GenerateUpiQrRequest) => paymentsApi.generateUpiQr(req),
  });
}
