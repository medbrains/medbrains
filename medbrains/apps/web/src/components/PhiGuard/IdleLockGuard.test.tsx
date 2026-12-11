import { authApi } from "@medbrains/api/modules/auth";
import {
  clearSession,
  endClientSession,
  SESSION_CHANNEL,
  useAuthStore,
  useModuleStore,
  useOrderBasketStore,
  usePermissionStore,
} from "@medbrains/stores";
import type { BasketItem, User } from "@medbrains/types";
import { QueryClient } from "@tanstack/react-query";
import { act, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAiAssistantStore } from "@/components/ai/assistant-store";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { useCollect } from "@/components/payments/collect/collect-store";
import { sessionService } from "@/services/session.service";
import { render, screen } from "@/test/test-utils";
import { IdleLockGuard } from "./IdleLockGuard";

vi.mock("@medbrains/api/modules/auth", () => ({
  authApi: { stepUp: vi.fn(), listPasskeys: vi.fn(async () => []) },
}));
vi.mock("@/services/session.service", () => ({
  sessionService: {
    me: vi.fn(async () => ({
      role: "doctor",
      permissions: [],
      must_change_password: false,
      mfa_enrollment_required: false,
    })),
    getTenantSettings: vi.fn(async () => []),
    refreshToken: vi.fn(async () => undefined),
    logout: vi.fn(async () => undefined),
  },
}));

const DOC = { id: "u1", username: "dr.asha", full_name: "Dr Asha Rao" } as User;

class MockBroadcastChannel {
  static peers = new Set<MockBroadcastChannel>();
  onmessage: ((ev: MessageEvent) => void) | null = null;
  constructor(public name: string) {
    MockBroadcastChannel.peers.add(this);
  }
  postMessage(data: unknown) {
    for (const p of MockBroadcastChannel.peers) {
      if (p !== this && p.name === this.name) p.onmessage?.({ data } as MessageEvent);
    }
  }
  close() {
    MockBroadcastChannel.peers.delete(this);
  }
}

beforeEach(() => {
  vi.stubGlobal("BroadcastChannel", MockBroadcastChannel);
  MockBroadcastChannel.peers.clear();
  window.sessionStorage.clear();
  window.localStorage.clear();
  useAuthStore.getState().setAuth(DOC);
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  MockBroadcastChannel.peers.clear();
  clearSession();
});

describe("zero-residue endClientSession & sessionStorage persistence", () => {
  it("stores auth in sessionStorage (not localStorage) and wipes all PHI stores + BroadcastChannel", () => {
    expect(window.sessionStorage.getItem("auth-storage")).toContain("dr.asha");
    expect(window.localStorage.getItem("auth-storage")).toBeNull();
    window.localStorage.setItem("auth-storage", "legacy-leak");
    useModuleStore.getState().setDisabledModules(["billing"]);
    usePermissionStore.getState().setPermissions("doctor", ["patients.view"]);
    useOrderBasketStore.getState().setContext("enc-9", "pat-9");
    useOrderBasketStore
      .getState()
      .addItem({ order_type: "medication", display_name: "Heparin" } as unknown as BasketItem);
    useAiAssistantStore.getState().offerDraft("Confidential note", "pat-9");
    useCollect.getState().open({ patientId: "pat-9" } as never);

    const qc = new QueryClient();
    qc.setQueryData(["patient", "pat-9"], { name: "Asha" });
    const received: unknown[] = [];
    const peer = new MockBroadcastChannel(SESSION_CHANNEL);
    peer.onmessage = (ev) => received.push(ev.data);
    endClientSession(qc);

    expect(useAuthStore.getState().user).toBeNull();
    expect(window.sessionStorage.getItem("auth-storage")).toBeNull();
    expect(window.localStorage.getItem("auth-storage")).toBeNull();
    expect(useOrderBasketStore.getState().patientId).toBeNull();
    expect(useOrderBasketStore.getState().items).toEqual([]);
    expect(window.sessionStorage.getItem("medbrains-order-basket")).toBeNull();
    expect(useAiAssistantStore.getState().draftOffer).toBeNull();
    expect(useCollect.getState().target).toBeNull();
    expect(qc.getQueryData(["patient", "pat-9"])).toBeUndefined();
    expect(received).toEqual([{ type: "logout" }]);
    peer.close();
  });

  it("rehydrates legacy/E2E localStorage auth-storage when sessionStorage is empty", async () => {
    window.sessionStorage.clear();
    window.localStorage.setItem(
      "auth-storage",
      JSON.stringify({ state: { user: DOC }, version: 0 }),
    );
    await useAuthStore.persist.rehydrate();
    expect(useAuthStore.getState().user?.username).toBe("dr.asha");
    useAuthStore.persist.clearStorage();
    expect(window.localStorage.getItem("auth-storage")).toBeNull();
  });
});

describe("IdleLockGuard", () => {
  it("locks on idle without wiping mounted clinical drafts, resets on activity, and unlocks via password", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const onLockChange = vi.fn();
    render(
      <>
        <textarea aria-label="Clinical note" defaultValue="Unsaved ICU discharge summary" />
        <IdleLockGuard
          idleTimeoutMs={5_000}
          hardWipeTimeoutMs={15_000}
          onLockChange={onLockChange}
        />
      </>,
    );

    await act(() => vi.advanceTimersByTimeAsync(3_000));
    fireEvent.pointerDown(window);
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    expect(screen.queryByText("Workstation locked")).not.toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(2_500));
    expect(screen.getByText("Workstation locked")).toBeInTheDocument();
    expect(onLockChange).toHaveBeenCalledWith(true);

    vi.mocked(authApi.stepUp).mockRejectedValueOnce(new Error("bad"));
    const input = screen.getByLabelText("Password");
    fireEvent.change(input, { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
    expect(await screen.findByText("Incorrect password. Try again.")).toBeInTheDocument();

    vi.mocked(authApi.stepUp).mockResolvedValueOnce(undefined as never);
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "good-pass" } });
    fireEvent.keyDown(screen.getByLabelText("Password"), { key: "Enter" });
    await act(() => Promise.resolve());
    expect(onLockChange).toHaveBeenLastCalledWith(false);
    expect(screen.getByLabelText("Clinical note")).toHaveValue("Unsaved ICU discharge summary");
  });

  it("locks immediately on Alt+L, syncs across tabs, supports manual wipe and 30m hard wipe", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const received: unknown[] = [];
    const peer = new MockBroadcastChannel(SESSION_CHANNEL);
    peer.onmessage = (ev) => received.push(ev.data);
    render(<IdleLockGuard idleTimeoutMs={10_000} hardWipeTimeoutMs={20_000} />);

    fireEvent.keyDown(window, { key: "l", altKey: true });
    expect(await screen.findByText("Workstation locked")).toBeInTheDocument();
    expect(received).toContainEqual({ type: "lock" });
    await act(() => vi.advanceTimersByTimeAsync(11_000));
    expect(sessionService.logout).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().user).toBeNull();
    peer.close();
  });

  it("responds to remote lock/logout broadcasts and manual sign-out button", async () => {
    const peer = new MockBroadcastChannel(SESSION_CHANNEL);
    render(<IdleLockGuard idleTimeoutMs={60_000} hardWipeTimeoutMs={120_000} />);

    act(() => peer.postMessage({ type: "activity" }));
    act(() => peer.postMessage({ type: "lock" }));
    expect(await screen.findByText("Workstation locked")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /sign out & wipe screen/i }));
    expect(sessionService.logout).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().user).toBeNull();

    useAuthStore.getState().setAuth(DOC);
    act(() => peer.postMessage({ type: "logout" }));
    expect(useAuthStore.getState().user).toBeNull();
    peer.close();
  });

  it("pauses ProtectedRoute 13-min silent token refresh while locked", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(
      <ProtectedRoute>
        <p>ward-board</p>
      </ProtectedRoute>,
    );
    expect(await screen.findByText("ward-board")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "l", altKey: true });
    expect(await screen.findByText("Workstation locked")).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(14 * 60 * 1000));
    expect(sessionService.refreshToken).not.toHaveBeenCalled();
  });
});
