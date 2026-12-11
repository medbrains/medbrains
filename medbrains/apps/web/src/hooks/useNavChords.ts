import { useEffect, useRef } from "react";

/** A two-key `g <key>` clinical navigation chord. */
export interface NavChord {
  key: string;
  path: string;
  label: string;
}

/** Bloomberg/Linear-style `G+<key>` workspace chords. */
export const NAV_CHORDS: readonly NavChord[] = [
  { key: "p", path: "/patients", label: "Patients" },
  { key: "o", path: "/opd", label: "OPD" },
  { key: "i", path: "/ipd", label: "IPD" },
  { key: "l", path: "/lab", label: "Laboratory" },
  { key: "m", path: "/pharmacy", label: "Pharmacy" },
  { key: "b", path: "/billing", label: "Billing" },
  { key: "s", path: "/settings", label: "Settings" },
];

const CHORD_PATHS = new Map(NAV_CHORDS.map((c) => [c.key, c.path]));
const EDITABLE_SELECTOR = "input,textarea,select,[contenteditable='true'],[contenteditable='']";

/** True when keyboard focus is inside a form input or contentEditable element. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  return Boolean(target.closest(EDITABLE_SELECTOR));
}

export interface UseNavChordsOptions {
  onNavigate: (path: string) => void;
  onOpenLegend?: () => void;
  enabled?: boolean;
  chordTimeoutMs?: number;
}

/** Classify a keydown into a navigation action, legend open, arm, or disarm. */
function classifyChordEvent(event: KeyboardEvent, armed: boolean): string | null {
  if (event.metaKey || event.ctrlKey || event.altKey || isEditableTarget(event.target)) return null;
  if (event.key === "Escape") return "disarm";
  if (event.key === "?") return "legend";
  const key = event.key.toLowerCase();
  if (armed) return CHORD_PATHS.get(key) ?? "disarm";
  return key === "g" && !event.shiftKey ? "arm" : null;
}

/** Registers input-safe `G+<key>` navigation chords and `?` shortcut legend trigger. */
export function useNavChords(options: UseNavChordsOptions): void {
  const { onNavigate, onOpenLegend, enabled = true, chordTimeoutMs = 1000 } = options;
  const cbRef = useRef({ onNavigate, onOpenLegend });
  cbRef.current = { onNavigate, onOpenLegend };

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
      } else if (action === "legend") {
        event.preventDefault();
        cbRef.current.onOpenLegend?.();
      } else if (action.startsWith("/")) {
        event.preventDefault();
        cbRef.current.onNavigate(action);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      disarm();
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [enabled, chordTimeoutMs]);
}
