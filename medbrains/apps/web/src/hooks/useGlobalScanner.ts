import { useEffect, useRef } from "react";
import { classifyScanPayload, type ScanPayload } from "@/lib/scan-payload";

/** Maximum buffered characters before a runaway burst is discarded. */
export const MAX_SCAN_BUFFER = 4096;

const EDITABLE_SELECTOR = "input,textarea,select,[contenteditable='true'],[contenteditable='']";
const PASS_THROUGH_MODIFIERS = new Set(["Shift", "CapsLock", "AltGraph"]);

export interface UseGlobalScannerOptions {
  /** Whether the window keydown listener is active (default `true`). */
  enabled?: boolean;
  /** Called once per completed scanner burst with the classified payload and raw string. */
  onScan: (payload: ScanPayload, raw: string) => void;
  /** Capture bursts even while focus is inside an editable field (default `false`). */
  allowInInputs?: boolean;
  /** Maximum milliseconds between consecutive keystrokes in a burst (default `50`). */
  maxInterKeyMs?: number;
  /** Minimum character count required before Enter/Tab emits a scan (default `4`). */
  minLength?: number;
}

interface ScanBufferState {
  value: string;
  lastAt: number;
  overflowed: boolean;
}

interface ScannerConfig {
  allowInInputs: boolean;
  maxInterKeyMs: number;
  minLength: number;
}

/** True when `target` is an editable form control without explicit `data-scan-capture="true"`. */
function isBlockedInputTarget(target: EventTarget | null, allowInInputs: boolean): boolean {
  if (allowInInputs || !(target instanceof Element)) return false;
  if (target.closest("[data-scan-capture='true']")) return false;
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  return Boolean(target.closest(EDITABLE_SELECTOR));
}

/** Reset the in-progress keyboard-wedge burst buffer. */
function resetBuffer(state: ScanBufferState): void {
  state.value = "";
  state.lastAt = 0;
  state.overflowed = false;
}

/** Emit a completed burst on Enter or Tab when timing and length match a scanner. */
function handleTerminator(
  event: KeyboardEvent,
  state: ScanBufferState,
  config: ScannerConfig,
  onScan: (payload: ScanPayload, raw: string) => void,
): void {
  const gap = Date.now() - state.lastAt;
  const valid =
    !state.overflowed && state.value.length >= config.minLength && gap <= config.maxInterKeyMs;
  const raw = state.value;
  resetBuffer(state);
  if (valid) {
    event.preventDefault();
    onScan(classifyScanPayload(raw), raw);
  }
}

/** Append a single printable keystroke, enforcing inter-key timing and buffer bounds. */
function appendPrintableKey(key: string, state: ScanBufferState, maxInterKeyMs: number): void {
  const now = Date.now();
  if (state.lastAt !== 0 && now - state.lastAt > maxInterKeyMs) resetBuffer(state);
  if (state.overflowed || state.value.length >= MAX_SCAN_BUFFER) {
    state.value = "";
    state.overflowed = true;
    state.lastAt = now;
    return;
  }
  state.value += key;
  state.lastAt = now;
}

/** Process one window `keydown` event against the scanner burst state machine. */
function processScannerKey(
  event: KeyboardEvent,
  state: ScanBufferState,
  config: ScannerConfig,
  onScan: (payload: ScanPayload, raw: string) => void,
): void {
  if (PASS_THROUGH_MODIFIERS.has(event.key)) return;
  if (
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    isBlockedInputTarget(event.target, config.allowInInputs)
  ) {
    resetBuffer(state);
    return;
  }
  if (event.key === "Enter" || event.key === "Tab") {
    handleTerminator(event, state, config, onScan);
    return;
  }
  if (event.key.length !== 1) {
    resetBuffer(state);
    return;
  }
  appendPrintableKey(event.key, state, config.maxInterKeyMs);
}

/** Listen globally for fast USB keyboard-wedge barcode/QR scanner bursts on `window`. */
export function useGlobalScanner(options: UseGlobalScannerOptions): void {
  const {
    enabled = true,
    onScan,
    allowInInputs = false,
    maxInterKeyMs = 50,
    minLength = 4,
  } = options;
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  useEffect(() => {
    if (!enabled) return;
    const state: ScanBufferState = { value: "", lastAt: 0, overflowed: false };
    const config: ScannerConfig = { allowInInputs, maxInterKeyMs, minLength };
    /** Forward window keydown events into the bounded burst detector. */
    const onKeyDown = (event: KeyboardEvent) =>
      processScannerKey(event, state, config, onScanRef.current);
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled, allowInInputs, maxInterKeyMs, minLength]);
}
