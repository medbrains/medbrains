/** Explicit-render Cloudflare Turnstile widget + server config query for public HIS forms. */
import { Box, useMantineColorScheme } from "@mantine/core";
import { publicApi } from "@medbrains/api/modules/public";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { Text } from "@/components/ui";

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      theme?: "light" | "dark" | "auto";
      size?: "normal" | "compact" | "flexible";
      callback?: (token: string) => void;
      "expired-callback"?: () => void;
      "error-callback"?: () => void;
    },
  ) => string;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
}

type TurnstileWindow = Window & { turnstile?: TurnstileApi };

let scriptPromise: Promise<TurnstileApi | null> | null = null;

/** Loads the Cloudflare Turnstile explicit-render script once per document. */
function loadTurnstile(): Promise<TurnstileApi | null> {
  const win = window as TurnstileWindow;
  if (win.turnstile) return Promise.resolve(win.turnstile);
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.addEventListener("load", () => resolve((window as TurnstileWindow).turnstile ?? null), {
      once: true,
    });
    script.addEventListener(
      "error",
      () => {
        script.remove();
        scriptPromise = null;
        resolve(null);
      },
      { once: true },
    );
    document.head.appendChild(script);
  });
  return scriptPromise;
}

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

/** Renders a Cloudflare Turnstile widget when `sitekey` is set and resets on `resetKey`. */
export function TurnstileWidget({
  sitekey,
  action,
  resetKey,
  onToken,
}: {
  sitekey: string | null | undefined;
  action: string;
  resetKey: number;
  onToken: (token: string | null) => void;
}) {
  const { colorScheme } = useMantineColorScheme();
  const [loadFailed, setLoadFailed] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;

  useEffect(() => {
    if (!sitekey) return;
    let cancelled = false;
    setLoadFailed(false);
    void loadTurnstile().then((turnstile) => {
      if (cancelled) return;
      if (!turnstile || !containerRef.current) {
        setLoadFailed(true);
        return;
      }
      widgetIdRef.current = turnstile.render(containerRef.current, {
        sitekey,
        action,
        theme: colorScheme === "dark" ? "dark" : "light",
        size: "flexible",
        callback: (token) => onTokenRef.current(token),
        "expired-callback": () => onTokenRef.current(null),
        "error-callback": () => onTokenRef.current(null),
      });
    });
    return () => {
      cancelled = true;
      const turnstile = (window as TurnstileWindow).turnstile;
      if (turnstile && widgetIdRef.current) {
        turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
      onTokenRef.current(null);
    };
  }, [sitekey, action, colorScheme]);

  useEffect(() => {
    if (resetKey === 0) return;
    const turnstile = (window as TurnstileWindow).turnstile;
    if (turnstile && widgetIdRef.current) {
      turnstile.reset(widgetIdRef.current);
    }
    onTokenRef.current(null);
  }, [resetKey]);

  if (!sitekey) return null;
  if (loadFailed) {
    return (
      <Text size="xs" tone="danger" role="alert">
        Human verification could not load. Disable ad-blockers or reload to continue.
      </Text>
    );
  }
  return <Box ref={containerRef} aria-label="Human verification check" />;
}

/** Manages Turnstile sitekey lookup, token state, reset lifecycle, and widget element in one call. */
export function useTurnstile(action: string) {
  const { data, isPending, isError } = useTurnstileConfigQuery();
  const sitekey = data?.sitekey ?? null;
  const [token, setToken] = useState<string | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const reset = useCallback(() => setResetKey((k) => k + 1), []);
  const ready = !isPending && !isError && (!sitekey || Boolean(token));
  const widget = isError ? (
    <Text size="xs" tone="danger" role="alert">
      Human verification check could not be reached. Reload the page to continue.
    </Text>
  ) : (
    <TurnstileWidget sitekey={sitekey} action={action} resetKey={resetKey} onToken={setToken} />
  );
  return { sitekey, token, ready, reset, widget };
}
