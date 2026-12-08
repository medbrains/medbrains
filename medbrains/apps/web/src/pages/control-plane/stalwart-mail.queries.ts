/** TanStack Query hooks for opt-in hardened Stalwart mail setup in Control Plane Studio (CP-2c.2). */
import { adminApi } from "@medbrains/api/modules/admin";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

const STATUS_KEY = ["control-plane", "stalwart-domain-status"] as const;
const MAX_DNS_POLLS = 20;

/** Reads live DNS verification status, polling up to 20 times while propagation is pending. */
export function useStalwartDomainStatusQuery(enabled: boolean) {
  return useQuery({
    queryKey: STATUS_KEY,
    queryFn: () => adminApi.getDomainStatus(),
    enabled,
    refetchInterval: (query) =>
      query.state.data && !query.state.data.all_ok && query.state.dataUpdateCount < MAX_DNS_POLLS
        ? 8000
        : false,
  });
}

/** Provisions a hospital mail domain on the hardened Stalwart server and refreshes DNS status. */
export function useProvisionStalwartDomainMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (domain: string) => adminApi.provisionMailDomain(domain),
    onSettled: () => void qc.invalidateQueries({ queryKey: STATUS_KEY }),
  });
}
