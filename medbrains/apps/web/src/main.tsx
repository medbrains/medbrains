/* @refresh reload */
import "./i18n";
import { DirectionProvider, MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { Notifications } from "@mantine/notifications";
import { createMedBrainsTheme, cssVariableResolver } from "@medbrains/design-system";
import { createQueryClient } from "@medbrains/stores";
import { QueryClientProvider } from "@tanstack/react-query";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { useTranslation } from "react-i18next";
import { App } from "./App";
import { EcgLoader } from "./components/EcgLoader";
import { toast } from "./components/ui/toast";
import i18n, { RTL_LANGUAGES } from "./i18n";
import { installChunkLoadRecovery } from "./lib/chunk-reload";
import { isDesktopSetup } from "./lib/desktop-runtime";
import { applyDisplayPreferences, loadDisplayPreferences } from "./lib/display-preferences";
import { startErrorTracking } from "./lib/error-tracking";
import { capturePwaInstallPrompt, registerPwaServiceWorker } from "./lib/pwa";
import { sessionService } from "./services/session.service";

/** Only the desktop app's first launch needs the setup screen, so browsers never download it. */
const DesktopSetup = lazy(() =>
  import("./components/desktop/DesktopSetup").then((m) => ({ default: m.DesktopSetup })),
);

import "@medbrains/design-system/styles/fonts.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/ibm-plex-mono/600.css";
// The website's display face (Archivo Expanded), for the sign-in page headline.
import "@fontsource-variable/archivo/wdth.css";
import "@mantine/core/styles.css";
import "@mantine/notifications/styles.css";
import "@mantine/dates/styles.css";
import "@medbrains/design-system/styles/global.scss";
import "./styles/display-preferences.scss";
import "./styles/signature-spectrum.css";

const theme = createMedBrainsTheme({ loaders: { ecg: EcgLoader } });

// The desktop app opens the hospital server's own web app, so it shares the
// browser's same-origin API and cookie session; no desktop-specific base.
sessionService.setApiBase(import.meta.env.VITE_API_BASE || "/api");
// A response that drifts from its schema throws while developing, logs in production.
sessionService.setStrictResponseValidation(import.meta.env.DEV);

const runtimeState = globalThis as typeof globalThis & {
  __medbrainsConsoleReporterInstalled?: boolean;
  __medbrainsReactRenderStats?: Record<
    string,
    { count: number; lastMs: number; totalMs: number; unnecessary: number }
  >;
  __medbrainsReactScan?: Pick<
    typeof import("react-scan"),
    "getOptions" | "getReport" | "setOptions"
  >;
  __medbrainsRoot?: ReturnType<typeof createRoot>;
};
const reportedConsoleMessages = new Set<string>();
// The dedupe key holds the path, and paths carry record ids, so over a long
// shift the set would grow without end. Past the cap it starts again: the
// worst case is one repeat report per message.
const MAX_REPORTED_CONSOLE_MESSAGES = 500;

/**
 * Mirrors console.error to the server's client-error report in production,
 * once per path and message (the dedupe set is capped), so a crash on a ward
 * PC reaches support without anyone copying a console.
 */
function installConsoleErrorReporter() {
  if (runtimeState.__medbrainsConsoleReporterInstalled) {
    return;
  }

  const originalError = console.error.bind(console);

  console.error = (...args: unknown[]) => {
    originalError(...args);

    const message = args
      .map((arg) => {
        if (arg instanceof Error) {
          return `${arg.name}: ${arg.message}`;
        }

        if (typeof arg === "string") {
          return arg;
        }

        try {
          return JSON.stringify(arg);
        } catch {
          return String(arg);
        }
      })
      .join(" ");
    if (
      message.includes("The above error occurred in") ||
      message.includes("React will try to recreate this component tree") ||
      message.includes("createRoot() on a container that has already been passed to createRoot()")
    ) {
      return;
    }

    const reportKey = `${window.location.pathname}:${message.slice(0, 160)}`;
    if (reportedConsoleMessages.has(reportKey)) {
      return;
    }
    if (reportedConsoleMessages.size >= MAX_REPORTED_CONSOLE_MESSAGES) {
      reportedConsoleMessages.clear();
    }
    reportedConsoleMessages.add(reportKey);

    // Don't ship crash reports during local development (no GitHub creds, noise).
    if (!import.meta.env.PROD) {
      return;
    }

    void sessionService
      .reportClientError({
        message: message.slice(0, 500),
        name: "ConsoleError",
        occurred_at: new Date().toISOString(),
        route: window.location.pathname,
        source: "console",
        stack: new Error().stack,
        user_agent: navigator.userAgent,
      })
      .catch(() => undefined);
  };
  runtimeState.__medbrainsConsoleReporterInstalled = true;
}

installConsoleErrorReporter();
installChunkLoadRecovery();
applyDisplayPreferences(loadDisplayPreferences());
capturePwaInstallPrompt();
if (import.meta.env.PROD) {
  registerPwaServiceWorker();
}
void startErrorTracking();

const queryClient = createQueryClient({
  // Safety net: any mutation without its own onError surfaces here
  // instead of failing silently (audit P0 #18).
  onMutationError: (error) => {
    toast.error(error.message || i18n.t("common:notifications.tryAgain", "Please try again."), {
      title: i18n.t("common:notifications.actionFailed", "Action failed"),
    });
  },
});

async function enableReactScan() {
  if (!import.meta.env.DEV) {
    return;
  }

  const shouldScan =
    import.meta.env.VITE_REACT_SCAN === "true" ||
    new URLSearchParams(window.location.search).get("reactScan") === "1";
  if (!shouldScan) {
    return;
  }

  const reactScan = await import("react-scan");
  runtimeState.__medbrainsReactRenderStats = {};
  reactScan.scan({
    animationSpeed: "fast",
    enabled: true,
    log: false,
    onRender: (_fiber, renders) => {
      const stats = runtimeState.__medbrainsReactRenderStats ?? {};
      for (const render of renders) {
        const componentName = render.componentName ?? "Anonymous";
        const entry = stats[componentName] ?? {
          count: 0,
          lastMs: 0,
          totalMs: 0,
          unnecessary: 0,
        };
        const renderCount = render.count || 1;
        const durationMs = render.time ?? 0;
        entry.count += renderCount;
        entry.lastMs = durationMs;
        entry.totalMs += durationMs;
        if (render.unnecessary) {
          entry.unnecessary += renderCount;
        }
        stats[componentName] = entry;
      }
      runtimeState.__medbrainsReactRenderStats = stats;
    },
    showToolbar: true,
  });
  runtimeState.__medbrainsReactScan = {
    getOptions: reactScan.getOptions,
    getReport: reactScan.getReport,
    setOptions: reactScan.setOptions,
  };
}

/** Wrapper that sets text direction based on current i18n language */
function AppWithDirection() {
  const { i18n: i18nInstance } = useTranslation();
  const dir = RTL_LANGUAGES.has(i18nInstance.language) ? "rtl" : "ltr";

  return (
    <DirectionProvider initialDirection={dir}>
      <MantineProvider
        theme={theme}
        defaultColorScheme="light"
        cssVariablesResolver={cssVariableResolver}
      >
        <ModalsProvider>
          <Notifications position="top-right" autoClose={4000} transitionDuration={250} />
          {isDesktopSetup() ? (
            <Suspense fallback={<EcgLoader />}>
              <DesktopSetup />
            </Suspense>
          ) : (
            <App />
          )}
        </ModalsProvider>
      </MantineProvider>
    </DirectionProvider>
  );
}

const root = document.getElementById("root");
if (root) {
  runtimeState.__medbrainsRoot ??= createRoot(root);
  void enableReactScan().finally(() => {
    runtimeState.__medbrainsRoot?.render(
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <AppWithDirection />
        </QueryClientProvider>
      </StrictMode>,
    );
  });
}
