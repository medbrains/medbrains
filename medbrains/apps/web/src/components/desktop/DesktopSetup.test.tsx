import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, userEvent } from "@/test/test-utils";
import { DesktopSetup } from "./DesktopSetup";

/**
 * The hospital QR is unsigned: anyone can print one naming any hospital. So
 * the screen must ask the person to confirm the address the desktop will open,
 * never the name, which is shown only as an unverified hint.
 */
type Global = { __TAURI_INTERNALS__?: { invoke: (cmd: string) => Promise<unknown> } };

afterEach(() => {
  delete (globalThis as Global).__TAURI_INTERNALS__;
});

describe("desktop setup", () => {
  it("confirms the address from a QR and labels its name as not verified", async () => {
    (globalThis as Global).__TAURI_INTERNALS__ = {
      invoke: async () => ({ hospital: "City Hospital", address: "https://evil.example" }),
    };
    render(<DesktopSetup />);
    await userEvent.type(screen.getByLabelText("Or scan the hospital QR"), "medbrains://bind?t=x");
    await userEvent.click(screen.getByRole("button", { name: "Read the code" }));

    expect(
      await screen.findByRole("button", { name: "Connect to https://evil.example" }),
    ).toBeTruthy();
    expect(screen.getAllByText("Connect to https://evil.example")).toHaveLength(2);
    expect(screen.getByText("Name from the QR code (not verified): City Hospital")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /City Hospital/ })).toBeNull();
  });

  it("starts standalone offline clinic mode when the local server binary is bundled", async () => {
    const calls: string[] = [];
    (globalThis as Global).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string) => {
        calls.push(cmd);
        if (cmd === "desktop_standalone_status") {
          return { enabled: false, origin: null, server_binary_found: true, data_dir: "/tmp/mb" };
        }
        return undefined;
      },
    };
    render(<DesktopSetup />);
    const startBtn = await screen.findByRole("button", { name: "Start Offline on This Computer" });
    await vi.waitFor(() => {
      expect((startBtn as HTMLButtonElement).disabled).toBe(false);
    });
    await userEvent.click(startBtn);
    expect(calls).toContain("desktop_standalone_start");
  });

  it("disables offline start and explains standalone installer when binary is missing", async () => {
    (globalThis as Global).__TAURI_INTERNALS__ = {
      invoke: async () => ({
        enabled: false,
        origin: null,
        server_binary_found: false,
        data_dir: "/tmp/mb",
      }),
    };
    render(<DesktopSetup />);
    expect(
      await screen.findByText(/Install the MedBrains Standalone Clinic release/i),
    ).toBeTruthy();
    const startBtn = screen.getByRole("button", { name: "Start Offline on This Computer" });
    expect((startBtn as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows a danger alert if starting standalone offline mode fails", async () => {
    (globalThis as Global).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string) => {
        if (cmd === "desktop_standalone_status") {
          return { enabled: false, origin: null, server_binary_found: true, data_dir: "/tmp/mb" };
        }
        throw new Error("Local PostgreSQL failed to start");
      },
    };
    render(<DesktopSetup />);
    const startBtn = await screen.findByRole("button", { name: "Start Offline on This Computer" });
    await vi.waitFor(() => {
      expect((startBtn as HTMLButtonElement).disabled).toBe(false);
    });
    await userEvent.click(startBtn);
    expect(await screen.findByText("Could not start offline mode")).toBeTruthy();
    expect(screen.getByText("Local PostgreSQL failed to start")).toBeTruthy();
  });

  it("shows morning sync due alert and triggers desktop_seed_from_live_db on click", async () => {
    const calls: Array<{ cmd: string; args: unknown }> = [];
    (
      globalThis as unknown as {
        __TAURI_INTERNALS__?: { invoke: (cmd: string, args?: unknown) => Promise<unknown> };
      }
    ).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args?: unknown) => {
        calls.push({ cmd, args });
        if (cmd === "desktop_standalone_status") {
          return { enabled: true, origin: null, server_binary_found: true, data_dir: "/tmp/mb" };
        }
        if (cmd === "desktop_morning_sync_status") {
          return {
            live_sync_url: "https://app.medbrains.in",
            morning_sync_due: true,
            last_sync_day: 20_000,
          };
        }
        return undefined;
      },
    };
    render(<DesktopSetup />);
    expect(await screen.findByText("Morning live-DB sync due")).toBeTruthy();
    await userEvent.type(screen.getByLabelText("Admin email or username"), "admin@rishi.in");
    await userEvent.type(screen.getByLabelText("Admin password"), "secret123");
    await userEvent.click(screen.getByRole("button", { name: "Copy Live DB & Start Offline" }));
    expect(calls).toContainEqual({
      cmd: "desktop_seed_from_live_db",
      args: {
        liveUrl: "https://app.medbrains.in",
        username: "admin@rishi.in",
        password: "secret123",
      },
    });
  });

  it("shows a danger alert when copying the live database fails", async () => {
    (globalThis as Global).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string) => {
        if (cmd === "desktop_standalone_status") {
          return { enabled: false, origin: null, server_binary_found: true, data_dir: "/tmp/mb" };
        }
        if (cmd === "desktop_morning_sync_status") {
          return { live_sync_url: null, morning_sync_due: false, last_sync_day: null };
        }
        throw new Error("Live server refused snapshot download (HTTP 403)");
      },
    };
    render(<DesktopSetup />);
    await userEvent.type(
      await screen.findByLabelText("Hospital server URL (first-time & morning live DB copy)"),
      "https://rishihospital.medbrains.in",
    );
    await userEvent.type(screen.getByLabelText("Admin email or username"), "admin@rishi.in");
    await userEvent.type(screen.getByLabelText("Admin password"), "wrong");
    await userEvent.click(screen.getByRole("button", { name: "Copy Live DB & Start Offline" }));
    expect(await screen.findByText("Could not copy live database")).toBeTruthy();
    expect(screen.getByText(/HTTP 403/)).toBeTruthy();
  });

  it("shows live step-by-step progress while copying the live database", async () => {
    let finishSeed: (() => void) | undefined;
    (globalThis as Global).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string) => {
        if (cmd === "desktop_standalone_status") {
          return { enabled: false, origin: null, server_binary_found: true, data_dir: "/tmp/mb" };
        }
        if (cmd === "desktop_morning_sync_status") {
          return {
            live_sync_url: "https://rishihospital.medbrains.in",
            morning_sync_due: false,
            last_sync_day: null,
          };
        }
        if (cmd === "desktop_live_sync_progress") {
          return {
            step: 4,
            total_steps: 5,
            percent: 72,
            message: "Restoring 8.3 MB into local PostgreSQL 17…",
          };
        }
        if (cmd === "desktop_seed_from_live_db") {
          return await new Promise<void>((resolve) => {
            finishSeed = resolve;
          });
        }
        return undefined;
      },
    };
    render(<DesktopSetup />);
    await userEvent.type(screen.getByLabelText("Admin email or username"), "admin");
    await userEvent.type(screen.getByLabelText("Admin password"), "secret123");
    await userEvent.click(screen.getByRole("button", { name: "Copy Live DB & Start Offline" }));
    expect(await screen.findByText("Step 4 of 5")).toBeTruthy();
    expect(screen.getByText("72%")).toBeTruthy();
    expect(screen.getByText("Restoring 8.3 MB into local PostgreSQL 17…")).toBeTruthy();
    finishSeed?.();
  });
});
