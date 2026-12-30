import { act, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SpotlightProvider } from "@/components/SpotlightProvider";
import { useIdempotentMutation } from "@/hooks/useIdempotentMutation";
import { isEditableTarget, NAV_CHORDS, useNavChords } from "@/hooks/useNavChords";
import { GatewayRefundModal } from "@/pages/billing/gateway-refund-modal";
import { paymentsService } from "@/services/payments.service";
import { render, screen, userEvent } from "@/test/test-utils";

vi.mock("@/hooks/useAiEnabled", () => ({ useAiEnabled: () => ({ enabled: false }) }));

describe("useIdempotentMutation", () => {
  it("deduplicates double-clicks, holds key on retry, rotates on success/reset, and ignores stale post-reset responses", async () => {
    let resolveFirst!: (val: string) => void;
    let resolveStale!: (val: string) => void;
    let rejectStale!: (err: Error) => void;
    const fn = vi
      .fn<(_: number, key: string) => Promise<string>>()
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            resolveFirst = r;
          }),
      )
      .mockRejectedValueOnce(new Error("504 timeout"))
      .mockResolvedValueOnce("ok")
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            resolveStale = r;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((_, rej) => {
            rejectStale = rej;
          }),
      );

    const { result } = renderHook(() => useIdempotentMutation(fn));
    const k1 = result.current.idempotencyKey;
    let p1!: Promise<string>;
    let p2!: Promise<string>;
    act(() => {
      p1 = result.current.execute(250);
      p2 = result.current.execute(250);
    });
    expect(result.current.status).toBe("submitting");
    expect(p1).toBe(p2);
    expect(fn).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveFirst("R-1");
      await p1;
    });
    expect(result.current.status).toBe("settled");
    expect(result.current.settledAt).not.toBeNull();
    const k2 = result.current.idempotencyKey;
    expect(k2).not.toBe(k1);

    await act(async () => {
      await expect(result.current.execute(300)).rejects.toThrow("504 timeout");
    });
    expect(result.current.status).toBe("failed");
    expect(result.current.idempotencyKey).toBe(k2);
    await act(async () => {
      await result.current.execute(300);
    });
    expect(fn).toHaveBeenLastCalledWith(300, k2);

    // Stale in-flight resolve/reject after reset() must not clobber the fresh idle receipt.
    let ps1!: Promise<string>;
    act(() => {
      ps1 = result.current.execute(400);
    });
    act(() => result.current.reset());
    const resetKey = result.current.idempotencyKey;
    await act(async () => {
      resolveStale("late");
      await ps1;
    });
    expect(result.current.status).toBe("idle");
    expect(result.current.idempotencyKey).toBe(resetKey);

    let ps2!: Promise<string>;
    act(() => {
      ps2 = result.current.execute(500);
    });
    act(() => result.current.reset());
    await act(async () => {
      rejectStale(new Error("late-err"));
      await expect(ps2).rejects.toThrow("late-err");
    });
    expect(result.current.status).toBe("idle");
  });

  it("wires idempotencyKey into GatewayRefundModal and resets on close", async () => {
    const user = userEvent.setup();
    const spy = vi.spyOn(paymentsService, "initiateRefund").mockResolvedValue({} as never);
    const onClose = vi.fn();
    render(
      <GatewayRefundModal
        paymentId="pay-1"
        maxAmount={500}
        opened
        onClose={onClose}
        onRefunded={vi.fn()}
      />,
    );
    await user.type(await screen.findByTestId("field-refund-reason"), "Duplicate charge");
    await user.click(screen.getByTestId("btn-confirm-refund"));
    expect(spy).toHaveBeenCalledWith(
      { payment_id: "pay-1", amount: 500, reason: "Duplicate charge" },
      expect.stringMatching(/^[0-9a-f-]{36}$/i),
    );
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("useNavChords", () => {
  afterEach(() => vi.useRealTimers());

  it.each(NAV_CHORDS)("navigates g + $key to $path", ({ key, path }) => {
    const onNavigate = vi.fn();
    renderHook(() => useNavChords({ onNavigate }));
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key });
    expect(onNavigate).toHaveBeenCalledWith(path);
  });

  it("ignores chords inside form/interactive controls, contentEditable, dialogs, and prevented events", () => {
    const onNavigate = vi.fn();
    const onOpenLegend = vi.fn();
    renderHook(() => useNavChords({ onNavigate, onOpenLegend }));

    const cb = Object.assign(document.createElement("input"), { type: "checkbox" });
    const rd = Object.assign(document.createElement("input"), { type: "radio" });
    const nodes = ["input", "textarea", "select", "button", "div", "div"].map((t) =>
      document.createElement(t),
    );
    nodes[4].setAttribute("role", "checkbox");
    nodes[5].setAttribute("contenteditable", "true");
    document.body.append(...nodes, cb, rd);
    for (const el of [...nodes, cb, rd]) {
      expect(isEditableTarget(el)).toBe(true);
      fireEvent.keyDown(el, { key: "g" });
      fireEvent.keyDown(el, { key: "p" });
      fireEvent.keyDown(el, { key: "?" });
    }
    expect(isEditableTarget(null)).toBe(false);
    const prevented = new KeyboardEvent("keydown", { key: "g", cancelable: true });
    prevented.preventDefault();
    window.dispatchEvent(prevented);
    fireEvent.keyDown(window, { key: "p" });
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.append(dialog);
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "p" });
    expect(onNavigate).not.toHaveBeenCalled();
    expect(onOpenLegend).not.toHaveBeenCalled();
    for (const el of [...nodes, cb, rd, dialog]) el.remove();
  });

  it("disarms on Escape, timeout, modifiers, Shift+G, enabled=false, and opens Spotlight legend on ?", async () => {
    vi.useFakeTimers();
    const onNavigate = vi.fn();
    const onOpenLegend = vi.fn();
    const { unmount } = renderHook(() =>
      useNavChords({ onNavigate, onOpenLegend, chordTimeoutMs: 500 }),
    );
    renderHook(() => useNavChords({ onNavigate, enabled: false }));
    for (const [key, m] of [
      ["g", 0],
      ["Escape", 0],
      ["p", 0],
      ["g", 0],
      ["z", 0],
      ["g", 1],
      ["p", 0],
      ["G", 2],
      ["p", 0],
    ] as const) {
      fireEvent.keyDown(window, { key, ctrlKey: m === 1, shiftKey: m === 2 });
    }
    fireEvent.keyDown(window, { key: "g" });
    vi.advanceTimersByTime(600);
    fireEvent.keyDown(window, { key: "o" });
    expect(onNavigate).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "?" });
    expect(onOpenLegend).toHaveBeenCalledTimes(1);
    unmount();
    vi.useRealTimers();
    render(<SpotlightProvider />);
    fireEvent.keyDown(window, { key: "?" });
    expect(await screen.findByRole("dialog", { name: "Keyboard shortcuts" })).toBeInTheDocument();
    expect(screen.getByText("Patients")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
  });
});
