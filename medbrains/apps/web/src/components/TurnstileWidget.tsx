/** HIS web Turnstile hook backed by the shared `@medbrains/design-system` TurnstileWidget. */
import { Text } from "@mantine/core";
import { publicApi } from "@medbrains/api/modules/public";
import { TurnstileWidget } from "@medbrains/design-system";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useState } from "react";

export { TurnstileWidget };

/** Queries the server's Turnstile configuration (`sitekey: null` on air-gapped on-prem installs). */
function useTurnstileConfigQuery() {
  return useQuery({
    queryKey: ["public-turnstile-config"],
    queryFn: () => publicApi.getTurnstileConfig(),
    staleTime: Number.POSITIVE_INFINITY,
    retry: 1,
  });
}

/** Fetches the server's active Turnstile sitekey (`null` on air-gapped on-prem installs). */
export function useTurnstileSitekey(): string | null {
  const { data } = useTurnstileConfigQuery();
  return data?.sitekey ?? null;
}

/** Manages Turnstile sitekey lookup, token state, reset lifecycle, and shared widget element. */
export function useTurnstile(action: string) {
  const { data, isPending, isError } = useTurnstileConfigQuery();
  const sitekey = data?.sitekey ?? null;
  const [token, setToken] = useState<string | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const reset = useCallback(() => setResetKey((k) => k + 1), []);
  const ready = !isPending && !isError && (!sitekey || Boolean(token));
  const widget = isError ? (
    <Text size="xs" c="red" role="alert">
      Human verification check could not be reached. Reload the page to continue.
    </Text>
  ) : (
    <TurnstileWidget sitekey={sitekey} action={action} resetKey={resetKey} onToken={setToken} />
  );
  return { sitekey, token, ready, reset, widget };
}
