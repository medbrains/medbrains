/**
 * Official Cloudflare Turnstile verification widget for DocTalk sign-in and clinic signup.
 * Fetches the active sitekey from /api/public/turnstile-config; renders nothing when disabled
 * (e.g. air-gapped on-prem installs or local dev).
 */
import { Box, Text } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import { resolveApiBase } from "../services/auth.service";

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      callback: (token: string) => void;
      "expired-callback"?: () => void;
      "error-callback"?: () => void;
    },
  ) => string;
  remove?: (widgetId: string) => void;
  reset?: (widgetId: string) => void;
}

export interface TurnstileBoxProps {
  serverBase: string;
  action?: string;
  resetNonce?: number;
  onToken: (token: string) => void;
  onRequiredChange?: (required: boolean) => void;
}

const SCRIPT_ID = "cf-turnstile-api-script";

/** Loads Cloudflare Turnstile's explicit-render script once per page. */
function ensureTurnstileScript(): Promise<TurnstileApi | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  const w = window as unknown as { turnstile?: TurnstileApi };
  if (w.turnstile) return Promise.resolve(w.turnstile);

  return new Promise((resolve) => {
    let script = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement("script");
      script.id = SCRIPT_ID;
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
    const deadline = Date.now() + 8000;
    const poll = window.setInterval(() => {
      if (w.turnstile) {
        window.clearInterval(poll);
        resolve(w.turnstile);
      } else if (Date.now() > deadline) {
        window.clearInterval(poll);
        resolve(null);
      }
    }, 100);
  });
}

/** Renders the Cloudflare Turnstile Managed widget when required by the server. */
export function TurnstileBox({
  serverBase,
  action = "his_login",
  resetNonce = 0,
  onToken,
  onRequiredChange,
}: TurnstileBoxProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const [sitekey, setSitekey] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const base = resolveApiBase(serverBase);
    fetch(`${base}/api/public/turnstile-config`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { sitekey?: string | null } | null) => {
        if (cancelled) return;
        const key = data?.sitekey?.trim() || null;
        setSitekey(key);
        onRequiredChange?.(Boolean(key));
      })
      .catch(() => {
        if (!cancelled) {
          setSitekey(null);
          onRequiredChange?.(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [serverBase, onRequiredChange]);

  useEffect(() => {
    if (!sitekey || !containerRef.current) return;
    let active = true;
    onToken("");
    void ensureTurnstileScript().then((api) => {
      if (!active || !api || !containerRef.current) return;
      containerRef.current.replaceChildren();
      widgetIdRef.current = api.render(containerRef.current, {
        sitekey,
        action,
        callback: (tok) => onToken(tok),
        "expired-callback": () => onToken(""),
        "error-callback": () => onToken(""),
      });
    });
    return () => {
      active = false;
      const w = window as unknown as { turnstile?: TurnstileApi };
      if (widgetIdRef.current && w.turnstile?.remove) {
        try {
          w.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore teardown errors
        }
        widgetIdRef.current = null;
      }
    };
  }, [sitekey, action, onToken]);

  useEffect(() => {
    if (!resetNonce || !widgetIdRef.current) return;
    const w = window as unknown as { turnstile?: TurnstileApi };
    w.turnstile?.reset?.(widgetIdRef.current);
    onToken("");
  }, [resetNonce, onToken]);

  if (!sitekey) return null;

  return (
    <Box>
      <div ref={containerRef} />
      <Text size="xs" c="dimmed" mt={4}>
        Protected by Cloudflare Turnstile security check.
      </Text>
    </Box>
  );
}
