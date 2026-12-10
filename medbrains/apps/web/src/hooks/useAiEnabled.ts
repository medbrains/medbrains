import { aiApi } from "@medbrains/api/modules/ai";
import { useHasPermission } from "@medbrains/stores";
import { P } from "@medbrains/types";
import { useQuery } from "@tanstack/react-query";

/** Shared React Query key for the hospital-wide AI on/off switch. */
export const AI_STATUS_QUERY_KEY = ["ai-status"] as const;

/**
 * Hospital-wide AI gate: returns `true` ONLY when both the signed-in user
 * holds `ai.assistant.use` AND the hospital's AI switch (`assistant_enabled`,
 * provider !== "off") is turned on. Fails closed so turning AI off hides every
 * AI trigger across the entire application.
 */
export function useAiEnabled(): { enabled: boolean; isLoading: boolean } {
  const canUse = useHasPermission(P.AI.ASSISTANT.USE);
  const { data, isLoading } = useQuery({
    queryKey: AI_STATUS_QUERY_KEY,
    queryFn: () => aiApi.getAiStatus(),
    enabled: canUse,
    staleTime: 60_000,
    retry: false,
  });
  return {
    enabled: canUse && data?.enabled === true,
    isLoading: canUse && isLoading,
  };
}
