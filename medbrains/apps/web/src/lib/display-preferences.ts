/** Per-device display density & accessibility preferences (MB-18, MB-20). */
export type DensityMode = "compact" | "comfortable" | "spacious";
export type FontScale = "100" | "112" | "125";
export interface DisplayPreferences {
  density: DensityMode;
  reducedMotion: boolean;
  highContrast: boolean;
  fontScale: FontScale;
}
export const DISPLAY_PREFS_STORAGE_KEY = "medbrains:display-prefs";
export const DEFAULT_DISPLAY_PREFERENCES: DisplayPreferences = {
  density: "comfortable",
  reducedMotion: false,
  highContrast: false,
  fontScale: "100",
};

/** Load persisted display preferences from localStorage with safe defaults. */
export function loadDisplayPreferences(): DisplayPreferences {
  try {
    const raw = window.localStorage.getItem(DISPLAY_PREFS_STORAGE_KEY);
    const p: Partial<DisplayPreferences> = raw ? JSON.parse(raw) : {};
    return {
      density: p.density === "compact" || p.density === "spacious" ? p.density : "comfortable",
      reducedMotion: p.reducedMotion === true,
      highContrast: p.highContrast === true,
      fontScale: p.fontScale === "112" || p.fontScale === "125" ? p.fontScale : "100",
    };
  } catch {
    return DEFAULT_DISPLAY_PREFERENCES;
  }
}

/** Apply display preferences to documentElement data attributes and return them. */
export function applyDisplayPreferences(p: DisplayPreferences): DisplayPreferences {
  if (typeof document !== "undefined") {
    const d = document.documentElement.dataset;
    [d.density, d.reducedMotion, d.highContrast, d.fontScale] = [
      p.density,
      String(p.reducedMotion),
      String(p.highContrast),
      p.fontScale,
    ];
  }
  return p;
}

/** Persist display preferences to localStorage and apply DOM attributes immediately. */
export function saveDisplayPreferences(p: DisplayPreferences): void {
  try {
    window.localStorage.setItem(DISPLAY_PREFS_STORAGE_KEY, JSON.stringify(p));
  } catch {}
  applyDisplayPreferences(p);
}

/** Hydrate and apply saved display preferences once at application startup. */
export const hydrateDisplayPreferences = (): DisplayPreferences =>
  applyDisplayPreferences(loadDisplayPreferences());
