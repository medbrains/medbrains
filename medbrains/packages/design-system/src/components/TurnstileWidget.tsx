/** Shared Cloudflare Turnstile widget (`interaction-only` by default) for MedBrains web surfaces. */
import { Box, Text, useMantineColorScheme } from "@mantine/core";
import { useEffect, useRef, useState } from "react";

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      theme?: "light" | "dark" | "auto";
      size?: "normal" | "compact" | "flexible";
      appearance?: "always" | "execute" | "interaction-only";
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

/** Loads the Cloudflare Turnstile explicit-render script once per document, retrying after errors. */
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

export interface TurnstileWidgetProps {
  sitekey: string | null | undefined;
  action: string;
  resetKey: number;
  onToken: (token: string | null) => void;
  compact?: boolean;
  appearance?: "always" | "execute" | "interaction-only";
}

/** Renders Cloudflare Turnstile silently (`interaction-only`) and surfaces a box only when needed. */
export function TurnstileWidget({
  sitekey,
  action,
  resetKey,
  onToken,
  compact = false,
  appearance = "interaction-only",
}: TurnstileWidgetProps) {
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
        size: compact ? "compact" : "flexible",
        appearance,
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
  }, [sitekey, action, colorScheme, compact, appearance]);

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
      <Text size="xs" c="red" role="alert">
        Human verification could not load. Disable ad-blockers or reload to continue.
      </Text>
    );
  }
  return <Box ref={containerRef} aria-label="Human verification check" />;
}
