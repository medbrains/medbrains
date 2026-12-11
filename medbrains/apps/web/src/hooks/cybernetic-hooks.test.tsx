import { act, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SpotlightProvider } from "@/components/SpotlightProvider";
import { useIdempotentMutation } from "@/hooks/useIdempotentMutation";
import { isEditableTarget, NAV_CHORDS, useNavChords } from "@/hooks/useNavChords";
import { render, screen } from "@/test/test-utils";

vi.mock("@/hooks/useAiEnabled", () => ({ useAiEnabled: () => ({ enabled: false }) }));

describe("useIdempotentMutation", () => {
  it("keeps the same key across double-clicks and retries, then rotates on success", async () => {
    let resolveFirst!: (val: { receiptId: string }) => void;
    const mutationFn = vi.fn(
      (_amount: number, _key: string) =>
        new Promise<{ receiptId: string }>((res) => {
          resolveFirst = res;
        }),
    );

    const { result } = renderHook(() => useIdempotentMutation(mutationFn));
    const firstKey = result.current.idempotencyKey;
    expect(result.current.status).toBe("idle");
    expect(result.current.settledAt).toBeNull();

    // Double-click while submitting must deduplicate to one call with the same key.
    let p1!: Promise<{ receiptId: string }>;
    let p2!: Promise<{ receiptId: string }>;
    act(() => {
      p1 = result.current.execute(250);
      p2 = result.current.execute(250);
    });
    expect(result.current.status).toBe("submitting");
    expect(p1).toBe(p2);
    expect(mutationFn).toHaveBeenCalledTimes(1);
    expect(mutationFn).toHaveBeenCalledWith(250, firstKey);

    await act(async () => {
      resolveFirst({ receiptId: "R-1" });
      await p1;
    });

    expect(result.current.status).toBe("settled");
    expect(result.current.settledKey).toBe(firstKey);
    expect(result.current.settledAt).not.toBeNull();
    expect(result.current.data).toEqual({ receiptId: "R-1" });
    expect(result.current.idempotencyKey).not.toBe(firstKey);
  });

  it("holds the exact same key after failure so retries are idempotent, and rotates on reset", async () => {
    const seenKeys: string[] = [];
    let attempt = 0;
    const mutationFn = vi.fn(async (_payload: string, key: string) => {
      seenKeys.push(key);
      attempt += 1;
      if (attempt === 1) throw new Error("504 timeout");
      return "ok";
    });

    const { result } = renderHook(() => useIdempotentMutation(mutationFn));
    const initialKey = result.current.idempotencyKey;

    await act(async () => {
      await expect(result.current.execute("dispense-1")).rejects.toThrow("504 timeout");
    });
    expect(result.current.status).toBe("failed");
    expect(result.current.idempotencyKey).toBe(initialKey);

    await act(async () => {
      await result.current.execute("dispense-1");
    });
    expect(seenKeys).toEqual([initialKey, initialKey]);
    const rotatedKey = result.current.idempotencyKey;
    expect(rotatedKey).not.toBe(initialKey);

    act(() => result.current.reset());
    expect(result.current.status).toBe("idle");
    expect(result.current.idempotencyKey).not.toBe(rotatedKey);
  });
});

describe("useNavChords", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(NAV_CHORDS)("navigates g + $key to $path", ({ key, path }) => {
    const onNavigate = vi.fn();
    renderHook(() => useNavChords({ onNavigate }));

    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key });
    expect(onNavigate).toHaveBeenCalledWith(path);
  });

  it("ignores chords and ? when focus is inside input, textarea, select, or contentEditable", () => {
    const onNavigate = vi.fn();
    const onOpenLegend = vi.fn();
    renderHook(() => useNavChords({ onNavigate, onOpenLegend }));

    const input = document.createElement("input");
    const textarea = document.createElement("textarea");
    const select = document.createElement("select");
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    document.body.append(input, textarea, select, editable);

    for (const el of [input, textarea, select, editable]) {
      expect(isEditableTarget(el)).toBe(true);
      fireEvent.keyDown(el, { key: "g" });
      fireEvent.keyDown(el, { key: "p" });
      fireEvent.keyDown(el, { key: "?" });
    }
    expect(isEditableTarget(null)).toBe(false);
    expect(onNavigate).not.toHaveBeenCalled();
    expect(onOpenLegend).not.toHaveBeenCalled();

    input.remove();
    textarea.remove();
    select.remove();
    editable.remove();
  });

  it("disarms on Escape, timeout, unknown second key, or modifier keys, and opens legend on ?", () => {
    vi.useFakeTimers();
    const onNavigate = vi.fn();
    const onOpenLegend = vi.fn();
    renderHook(() => useNavChords({ onNavigate, onOpenLegend, chordTimeoutMs: 500 }));

    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.keyDown(window, { key: "p" });
    expect(onNavigate).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "g" });
    vi.advanceTimersByTime(600);
    fireEvent.keyDown(window, { key: "o" });
    expect(onNavigate).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "z" });
    fireEvent.keyDown(window, { key: "g", ctrlKey: true });
    fireEvent.keyDown(window, { key: "p" });
    expect(onNavigate).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "?" });
    expect(onOpenLegend).toHaveBeenCalledTimes(1);
  });

  it("respects enabled=false and opens/closes the shortcut legend modal in SpotlightProvider", async () => {
    const onNavigate = vi.fn();
    renderHook(() => useNavChords({ onNavigate, enabled: false }));
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "p" });
    expect(onNavigate).not.toHaveBeenCalled();

    render(<SpotlightProvider />);
    expect(screen.queryByRole("dialog", { name: "Keyboard shortcuts" })).toBeNull();
    fireEvent.keyDown(window, { key: "?" });
    expect(await screen.findByRole("dialog", { name: "Keyboard shortcuts" })).toBeInTheDocument();
    expect(screen.getByText("Patients")).toBeInTheDocument();
    expect(screen.getByText("Pharmacy")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
  });

  it("ignores Shift+G, unmounted timers, and nested contentEditable children", () => {
    const onNavigate = vi.fn();
    const { unmount } = renderHook(() => useNavChords({ onNavigate }));
    fireEvent.keyDown(window, { key: "G", shiftKey: true });
    fireEvent.keyDown(window, { key: "p" });
    expect(onNavigate).not.toHaveBeenCalled();

    const host = document.createElement("div");
    host.setAttribute("contenteditable", "");
    const child = document.createElement("span");
    host.appendChild(child);
    document.body.appendChild(host);
    expect(isEditableTarget(child)).toBe(true);
    fireEvent.keyDown(child, { key: "g" });
    fireEvent.keyDown(child, { key: "b" });
    expect(onNavigate).not.toHaveBeenCalled();
    host.remove();

    fireEvent.keyDown(window, { key: "g" });
    unmount();
    fireEvent.keyDown(window, { key: "p" });
    expect(onNavigate).not.toHaveBeenCalled();
  });
});
