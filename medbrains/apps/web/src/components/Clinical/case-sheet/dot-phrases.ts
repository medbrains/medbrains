/**
 * Clinician DotPhrases / SmartPhrases engine for 15-second OPD charting (MB-278).
 *
 * Works 100% locally and offline (independent of AI toggle). Supports built-in clinical
 * shortcuts (`.dm2`, `.htn`, `.uri`, `.gerd`, `.postop`, `.anc`, `.peds`, `.normal`)
 * plus personal doctor-defined phrases saved in localStorage.
 */

export interface DotPhrase {
  /** Trigger starting with a dot, e.g. `.dm2`. */
  trigger: string;
  /** Short human label shown in picker chips. */
  label: string;
  /** Clinical text inserted when expanded. */
  body: string;
}

const STORAGE_KEY = "medbrains:doctor-dot-phrases:v1";

/** Built-in hospital DotPhrases ready for immediate OPD use. */
export const DEFAULT_DOT_PHRASES: ReadonlyArray<DotPhrase> = [
  {
    trigger: ".dm2",
    label: "Type 2 DM follow-up",
    body: "Known Type 2 Diabetes Mellitus on oral hypoglycaemics. Counselled on low-glycaemic diet, 30 min daily walk, foot inspection, and SMBG log. Review HbA1c, FBS/PPBS, and renal profile at next visit (@DATE@).",
  },
  {
    trigger: ".htn",
    label: "Hypertension review",
    body: "Known Essential Hypertension. Advised low-sodium DASH diet (<5g salt/day), regular home BP monitoring, medication adherence, and warning signs (chest pain, severe headache, visual blurring).",
  },
  {
    trigger: ".uri",
    label: "Acute URI / viral fever",
    body: "Acute upper respiratory viral illness without red-flag signs. Lungs clear bilaterally, SpO2 normal. Advised adequate hydration, rest, antipyretic SOS, and immediate return if persistent high fever >3 days or breathlessness.",
  },
  {
    trigger: ".gerd",
    label: "GERD / gastritis",
    body: "Epigastric discomfort / acid reflux without alarm symptoms. Advised small frequent meals, avoid late dinners/spicy/caffeinated foods, elevate head end of bed, and follow up if symptoms persist >2 weeks.",
  },
  {
    trigger: ".postop",
    label: "Post-op wound check",
    body: "Post-operative review (@DATE@): Surgical wound clean, dry, and well-approximated with no erythema, warmth, or discharge. Afebrile, tolerating oral diet. Continue wound hygiene and scheduled suture review.",
  },
  {
    trigger: ".normal",
    label: "Normal systemic exam",
    body: "General: Alert, oriented, afebrile, no pallor/icterus/cyanosis/clubbing/edema. CVS: S1 S2 normal, no murmurs. RS: Bilateral air entry equal, clear. P/A: Soft, non-tender, no organomegaly. CNS: No focal deficit.",
  },
];

/** Loads personal doctor DotPhrases merged ahead of built-in defaults. */
export function loadDotPhrases(): DotPhrase[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [...DEFAULT_DOT_PHRASES];
    const custom = JSON.parse(raw) as unknown;
    if (!Array.isArray(custom)) return [...DEFAULT_DOT_PHRASES];
    const valid = custom.filter(
      (x): x is DotPhrase =>
        typeof x === "object" &&
        x !== null &&
        typeof (x as DotPhrase).trigger === "string" &&
        typeof (x as DotPhrase).body === "string",
    );
    const seen = new Set(valid.map((p) => p.trigger.toLowerCase()));
    return [...valid, ...DEFAULT_DOT_PHRASES.filter((p) => !seen.has(p.trigger.toLowerCase()))];
  } catch {
    return [...DEFAULT_DOT_PHRASES];
  }
}

/** Saves a custom doctor DotPhrase into localStorage. */
export function saveCustomDotPhrase(phrase: DotPhrase): DotPhrase[] {
  const trigger = phrase.trigger.startsWith(".")
    ? phrase.trigger.trim().toLowerCase()
    : `.${phrase.trigger.trim().toLowerCase()}`;
  const existing = loadDotPhrases().filter((p) => p.trigger.toLowerCase() !== trigger);
  const next = [{ ...phrase, trigger }, ...existing];
  try {
    const builtInTriggers = new Set(DEFAULT_DOT_PHRASES.map((p) => p.trigger));
    const customOnly = next.filter(
      (p) =>
        !builtInTriggers.has(p.trigger) ||
        DEFAULT_DOT_PHRASES.find((d) => d.trigger === p.trigger)?.body !== p.body,
    );
    localStorage.setItem(STORAGE_KEY, JSON.stringify(customOnly));
  } catch {
    // Storage quota or private mode: keep in-memory expansion working.
  }
  return next;
}

/** Expands dynamic tokens (`@DATE@`) inside a DotPhrase body. */
export function renderDotPhraseBody(body: string, now: Date = new Date()): string {
  const isoDate = now.toISOString().slice(0, 10);
  return body.replaceAll("@DATE@", isoDate);
}

/**
 * Replaces a trailing `.trigger` token (e.g. `.dm2`) in plain or HTML note text
 * when matched against the doctor's DotPhrase list.
 */
export function expandDotPhraseInText(
  input: string,
  phrases: ReadonlyArray<DotPhrase>,
  now: Date = new Date(),
): { expanded: boolean; text: string } {
  for (const phrase of phrases) {
    const escaped = phrase.trigger.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(^|[\\s>])${escaped}(?=[\\s<]|$)`, "i");
    if (re.test(input)) {
      const rendered = renderDotPhraseBody(phrase.body, now);
      return { expanded: true, text: input.replace(re, `$1${rendered}`) };
    }
  }
  return { expanded: false, text: input };
}
