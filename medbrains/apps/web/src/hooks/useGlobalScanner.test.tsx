import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_SCAN_BUFFER,
  type UseGlobalScannerOptions,
  useGlobalScanner,
} from "./useGlobalScanner";

function ScannerHarness(props: UseGlobalScannerOptions) {
  useGlobalScanner(props);
  return (
    <div>
      <input aria-label="Regular input" />
      <input aria-label="Opt-in scan input" data-scan-capture="true" />
    </div>
  );
}

function sendBurst(
  target: EventTarget,
  text: string,
  gapMs: number,
  terminator: "Enter" | "Tab" = "Enter",
): KeyboardEvent {
  for (const ch of text) {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key: ch, bubbles: true, cancelable: true }),
    );
    vi.advanceTimersByTime(gapMs);
  }
  const end = new KeyboardEvent("keydown", { key: terminator, bubbles: true, cancelable: true });
  target.dispatchEvent(end);
  return end;
}

describe("useGlobalScanner", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T10:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("emits classified payload on a fast burst and prevents default Enter submit", () => {
    const onScan = vi.fn();
    render(<ScannerHarness onScan={onScan} />);

    const endEvent = sendBurst(window, "MB:P:RH-000111", 10, "Enter");

    expect(endEvent.defaultPrevented).toBe(true);
    expect(onScan).toHaveBeenCalledTimes(1);
    expect(onScan).toHaveBeenCalledWith(
      { kind: "mb_patient", uhid: "RH-000111", raw: "MB:P:RH-000111" },
      "MB:P:RH-000111",
    );
  });

  it("ignores slow human typing, short bursts, non-printable resets, and disabled state", () => {
    const onScan = vi.fn();
    const { rerender } = render(<ScannerHarness onScan={onScan} />);

    const slowEnd = sendBurst(window, "RH-000111", 120, "Enter");
    sendBurst(window, "AB1", 10, "Tab");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift", bubbles: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "A", bubbles: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));

    expect(slowEnd.defaultPrevented).toBe(false);
    expect(onScan).not.toHaveBeenCalled();

    rerender(<ScannerHarness onScan={onScan} enabled={false} />);
    sendBurst(window, "MB:P:RH-000111", 10, "Enter");
    expect(onScan).not.toHaveBeenCalled();
  });

  it("ignores editable inputs unless allowInInputs or data-scan-capture is set", () => {
    const onScan = vi.fn();
    const { getByLabelText, rerender } = render(<ScannerHarness onScan={onScan} />);

    const regular = getByLabelText("Regular input");
    const optIn = getByLabelText("Opt-in scan input");

    sendBurst(regular, "MB:V:V-100", 10);
    expect(onScan).not.toHaveBeenCalled();

    sendBurst(optIn, "MB:V:V-100", 10, "Tab");
    expect(onScan).toHaveBeenCalledTimes(1);

    rerender(<ScannerHarness onScan={onScan} allowInInputs />);
    sendBurst(regular, "MB:RX:RX-9", 10);
    expect(onScan).toHaveBeenCalledTimes(2);
  });

  it("discards oversized bursts safely and cleans up listener on unmount", () => {
    const onScan = vi.fn();
    const { unmount } = render(<ScannerHarness onScan={onScan} />);

    for (let i = 0; i < MAX_SCAN_BUFFER + 10; i += 1) {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "A", bubbles: true }));
      vi.advanceTimersByTime(1);
    }
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(onScan).not.toHaveBeenCalled();

    unmount();
    sendBurst(window, "MB:P:AFTER-UNMOUNT", 10);
    expect(onScan).not.toHaveBeenCalled();
  });
});
