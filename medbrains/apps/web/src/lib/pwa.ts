import { useState } from "react";
import { useEffectOnce } from "react-use";
import { isTauriDesktopRuntime } from "./desktop-runtime";

/** Browser-provided PWA install prompt event (Chromium / Edge). */
export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
let captureInstalled = false;

/** Notifies subscribed React components when PWA install availability changes. */
function notifyInstallListeners(): void {
  for (const listener of listeners) listener();
}

/** Captures the browser's `beforeinstallprompt` event so the UI can trigger PWA installation. */
export function capturePwaInstallPrompt(): void {
  if (captureInstalled || typeof window === "undefined" || isTauriDesktopRuntime()) return;
  captureInstalled = true;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    notifyInstallListeners();
  });
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    notifyInstallListeners();
  });
}

/** Registers the offline app-shell Service Worker in browser sessions (skipped on Tauri desktop). */
export function registerPwaServiceWorker(): void {
  if (typeof navigator === "undefined" || isTauriDesktopRuntime()) return;
  if (!("serviceWorker" in navigator)) return;
  void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
}

/** Triggers the deferred native browser PWA install dialog if available. */
export async function triggerPwaInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  if (!deferredPrompt) return "unavailable";
  const promptEvent = deferredPrompt;
  deferredPrompt = null;
  notifyInstallListeners();
  await promptEvent.prompt();
  const { outcome } = await promptEvent.userChoice;
  return outcome;
}

/** Hook exposing whether the browser PWA install prompt is currently ready and its trigger. */
export function usePwaInstall(): {
  canInstall: boolean;
  promptInstall: () => Promise<"accepted" | "dismissed" | "unavailable">;
} {
  const [canInstall, setCanInstall] = useState(() => deferredPrompt !== null);
  useEffectOnce(() => {
    capturePwaInstallPrompt();
    const sync = () => setCanInstall(deferredPrompt !== null);
    listeners.add(sync);
    sync();
    return () => {
      listeners.delete(sync);
    };
  });
  return { canInstall, promptInstall: triggerPwaInstall };
}

/** Resets module PWA prompt state between unit tests. */
export function resetPwaInstallForTests(): void {
  deferredPrompt = null;
  listeners.clear();
  captureInstalled = false;
}
