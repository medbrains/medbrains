import { afterEach, describe, expect, it, vi } from "vitest";
import { LauncherHeader } from "@/features/launcher/LauncherHeader";
import { render, screen, userEvent } from "@/test/test-utils";
import {
  type BeforeInstallPromptEvent,
  capturePwaInstallPrompt,
  registerPwaServiceWorker,
  resetPwaInstallForTests,
  triggerPwaInstall,
} from "./pwa";

type GlobalWithTauri = typeof globalThis & {
  __TAURI_INTERNALS__?: { invoke: () => Promise<void> };
};

afterEach(() => {
  resetPwaInstallForTests();
  delete (globalThis as GlobalWithTauri).__TAURI_INTERNALS__;
  vi.restoreAllMocks();
});

describe("PWA install & Service Worker", () => {
  it("registers /sw.js in browsers and skips inside Tauri desktop runtime", () => {
    const register = vi.fn().mockResolvedValue({});
    Object.defineProperty(navigator, "serviceWorker", {
      value: { register },
      configurable: true,
    });

    registerPwaServiceWorker();
    expect(register).toHaveBeenCalledWith("/sw.js", { scope: "/" });

    register.mockClear();
    (globalThis as GlobalWithTauri).__TAURI_INTERNALS__ = { invoke: async () => undefined };
    registerPwaServiceWorker();
    expect(register).not.toHaveBeenCalled();
  });

  it("captures beforeinstallprompt, shows Install app button in LauncherHeader, and triggers install", async () => {
    expect(await triggerPwaInstall()).toBe("unavailable");
    capturePwaInstallPrompt();
    render(<LauncherHeader query="" onQueryChange={() => undefined} />);
    expect(screen.queryByRole("button", { name: "Install app" })).toBeNull();

    const promptMock = vi.fn().mockResolvedValue(undefined);
    const evt = new Event("beforeinstallprompt") as BeforeInstallPromptEvent;
    evt.prompt = promptMock;
    evt.userChoice = Promise.resolve({ outcome: "accepted" });
    window.dispatchEvent(evt);

    const installBtn = await screen.findByRole("button", { name: "Install app" });
    await userEvent.click(installBtn);
    expect(promptMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Install app" })).toBeNull();
  });

  it("clears the deferred prompt when appinstalled fires", async () => {
    capturePwaInstallPrompt();
    const evt = new Event("beforeinstallprompt") as BeforeInstallPromptEvent;
    evt.prompt = vi.fn().mockResolvedValue(undefined);
    evt.userChoice = Promise.resolve({ outcome: "dismissed" });
    window.dispatchEvent(evt);
    window.dispatchEvent(new Event("appinstalled"));
    expect(await triggerPwaInstall()).toBe("unavailable");
  });
});
