import { useEffect, useRef } from "react";

/** Bloomberg/Linear-style `G+<key>` workspace chords. */
export const NAV_CHORDS = [
  { key: "p", path: "/patients", label: "Patients" },
  { key: "o", path: "/opd", label: "OPD" },
  { key: "i", path: "/ipd", label: "IPD" },
  { key: "l", path: "/lab", label: "Laboratory" },
  { key: "m", path: "/pharmacy", label: "Pharmacy" },
  { key: "b", path: "/billing", label: "Billing" },
  { key: "s", path: "/settings", label: "Settings" },
] as const;

const CHORD_PATHS = new Map<string, string>(NAV_CHORDS.map((c) => [c.key, c.path]));
const INTERACTIVE =
  "input,textarea,select,button,[contenteditable='true'],[contenteditable=''],[role='textbox'],[role='combobox'],[role='checkbox'],[role='radio'],[role='switch'],[role='slider']";

/** True when keyboard focus is inside a form control, interactive widget, or contentEditable region. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return (
    (target instanceof HTMLElement && target.isContentEditable) ||
    Boolean(target.closest(INTERACTIVE))
  );
}

/** Classify a keydown into a navigation path, legend trigger, arm, or disarm. */
function classifyChordEvent(e: KeyboardEvent, armed: boolean): string | null {
  const blocked =
    e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isEditableTarget(e.target);
  if (blocked || document.querySelector("[role='dialog'],[aria-modal='true']")) return null;
  if (e.key === "Escape") return "disarm";
  if (e.key === "?") return "legend";
  const k = e.key.toLowerCase();
  return armed ? (CHORD_PATHS.get(k) ?? "disarm") : k === "g" && !e.shiftKey ? "arm" : null;
}

/** Registers input-safe `G+<key>` navigation chords and `?` shortcut legend trigger. */
export function useNavChords(options: {
  onNavigate: (path: string) => void;
  onOpenLegend?: () => void;
  enabled?: boolean;
  chordTimeoutMs?: number;
}): void {
  const { enabled = true, chordTimeoutMs = 1000 } = options;
  const cbRef = useRef(options);
  cbRef.current = options;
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
        if (action === "legend") cbRef.current.onOpenLegend?.();
        else cbRef.current.onNavigate(action);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      disarm();
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [enabled, chordTimeoutMs]);
}
