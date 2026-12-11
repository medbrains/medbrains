import { useEffect, useRef } from "react";

/** Bloomberg/Linear-style `G+<key>` workspace chords. */
export const NAV_CHORDS = (
  [
    ["p", "/patients", "Patients"],
    ["o", "/opd", "OPD"],
    ["i", "/ipd", "IPD"],
    ["l", "/lab", "Laboratory"],
    ["m", "/pharmacy", "Pharmacy"],
    ["b", "/billing", "Billing"],
    ["s", "/settings", "Settings"],
  ] satisfies readonly (readonly [string, string, string])[]
).map(([key, path, label]) => ({ key, path, label }));

const CHORD_PATHS = new Map<string, string>(NAV_CHORDS.map((c) => [c.key, c.path]));
const INTERACTIVE =
  "input,textarea,select,button,[contenteditable='true'],[contenteditable=''],[role='textbox'],[role='combobox'],[role='checkbox'],[role='radio'],[role='switch'],[role='slider']";
/** True when keyboard focus is inside a form control, interactive widget, or contentEditable region. */
export const isEditableTarget = (t: EventTarget | null): boolean =>
  t instanceof Element &&
  ((t instanceof HTMLElement && t.isContentEditable) || Boolean(t.closest(INTERACTIVE)));
/** Classify a keydown into a navigation path, legend trigger, arm, or disarm. */
function classifyChordEvent(e: KeyboardEvent, armed: boolean): string | null {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isEditableTarget(e.target))
    return null;
  if (document.querySelector("[role='dialog'],[aria-modal='true']")) return null;
  if (e.key === "Escape") return "disarm";
  if (e.key === "?") return "legend";
  const k = e.key.toLowerCase();
  return armed ? (CHORD_PATHS.get(k) ?? "disarm") : k === "g" && !e.shiftKey ? "arm" : null;
}
/** Registers input-safe `G+<key>` navigation chords and `?` shortcut legend trigger. */
export function useNavChords(opts: {
  onNavigate: (path: string) => void;
  onOpenLegend?: () => void;
  enabled?: boolean;
  chordTimeoutMs?: number;
}): void {
  const { enabled = true, chordTimeoutMs = 1000 } = opts;
  const cbRef = useRef(opts);
  cbRef.current = opts;
  useEffect(() => {
    if (!enabled) return;
    let armed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    /** Cancel any armed `g` prefix and clear its timeout. */
    const disarm = () => {
      armed = false;
      if (timer !== null) clearTimeout(timer);
      timer = null;
    };
    /** Dispatch global chord keydown events. */
    const onKeyDown = (event: KeyboardEvent) => {
      const action = classifyChordEvent(event, armed);
      if (!action) return;
      disarm();
      if (action === "arm") {
        armed = true;
        timer = setTimeout(disarm, chordTimeoutMs);
      } else if (action !== "disarm") {
        event.preventDefault();
        action === "legend" ? cbRef.current.onOpenLegend?.() : cbRef.current.onNavigate(action);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      disarm();
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [enabled, chordTimeoutMs]);
}
