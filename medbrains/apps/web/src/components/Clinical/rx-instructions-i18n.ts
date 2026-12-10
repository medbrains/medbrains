/**
 * Regional-language prescription dosage & timing formatter (MB-278).
 *
 * Parses structured JSON instructions (`{"_v":1,"food_timing":"after_food","time_slots":["morning"]}`)
 * and standard clinical frequency codes (`OD`, `BD`, `TDS`, `QID`, `HS`, `SOS`, `1-0-1`) into
 * clear patient-facing instructions across 9 Indian languages.
 */

export type RxPrintLanguage = "en" | "hi" | "ta" | "te" | "kn" | "mr" | "gu" | "bn" | "ml";

/** Select options for prescription print language pickers. */
export const RX_PRINT_LANGUAGE_OPTIONS: ReadonlyArray<{ value: RxPrintLanguage; label: string }> = [
  { value: "en", label: "English" },
  { value: "hi", label: "Hindi (हिन्दी)" },
  { value: "ta", label: "Tamil (தமிழ்)" },
  { value: "te", label: "Telugu (తెలుగు)" },
  { value: "kn", label: "Kannada (ಕನ್ನಡ)" },
  { value: "mr", label: "Marathi (मराठी)" },
  { value: "gu", label: "Gujarati (ગુજરાતી)" },
  { value: "bn", label: "Bengali (বাংলা)" },
  { value: "ml", label: "Malayalam (മലയാളം)" },
];

interface LangStrings {
  after_food: string;
  before_food: string;
  with_food: string;
  empty_stomach: string;
  morning: string;
  afternoon: string;
  evening: string;
  night: string;
  od: string;
  bd: string;
  tds: string;
  qid: string;
  hs: string;
  sos: string;
  stat: string;
}

const DICT: Record<RxPrintLanguage, LangStrings> = {
  en: {
    after_food: "After food",
    before_food: "Before food",
    with_food: "With food",
    empty_stomach: "On empty stomach",
    morning: "Morning",
    afternoon: "Afternoon",
    evening: "Evening",
    night: "Night",
    od: "Once daily",
    bd: "Twice daily",
    tds: "Three times daily",
    qid: "Four times daily",
    hs: "At bedtime",
    sos: "As needed",
    stat: "Immediately (single dose)",
  },
  hi: {
    after_food: "खाने के बाद",
    before_food: "खाने से पहले",
    with_food: "खाने के साथ",
    empty_stomach: "खाली पेट",
    morning: "सुबह",
    afternoon: "दोपहर",
    evening: "शाम",
    night: "रात",
    od: "दिन में 1 बार",
    bd: "दिन में 2 बार",
    tds: "दिन में 3 बार",
    qid: "दिन में 4 बार",
    hs: "सोने से पहले",
    sos: "जरूरत पड़ने पर",
    stat: "तुरंत (एक खुराक)",
  },
  ta: {
    after_food: "உணவுக்குப் பின்",
    before_food: "உணவுக்கு முன்",
    with_food: "உணவுடன்",
    empty_stomach: "வெறும் வயிற்றில்",
    morning: "காலை",
    afternoon: "மதியம்",
    evening: "மாலை",
    night: "இரவு",
    od: "தினமும் 1 முறை",
    bd: "தினமும் 2 முறை",
    tds: "தினமும் 3 முறை",
    qid: "தினமும் 4 முறை",
    hs: "தூங்குவதற்கு முன்",
    sos: "தேவைப்படும்போது",
    stat: "உடனடியாக",
  },
  te: {
    after_food: "భోజనం తర్వాత",
    before_food: "భోజనానికి ముందు",
    with_food: "భోజనంతో పాటు",
    empty_stomach: "ఖాళీ కడుపుతో",
    morning: "ఉదయం",
    afternoon: "మధ్యాహ్నం",
    evening: "సాయంత్రం",
    night: "రాత్రి",
    od: "రోజుకు 1 సారి",
    bd: "రోజుకు 2 సార్లు",
    tds: "రోజుకు 3 సార్లు",
    qid: "రోజుకు 4 సార్లు",
    hs: "నిద్రపోయే ముందు",
    sos: "అవసరమైనప్పుడు",
    stat: "వెంటనే",
  },
  kn: {
    after_food: "ಊಟದ ನಂತರ",
    before_food: "ಊಟದ ಮೊದಲು",
    with_food: "ಊಟದ ಜೊತೆ",
    empty_stomach: "ಖಾಲಿ ಹೊಟ್ಟೆಯಲ್ಲಿ",
    morning: "ಬೆಳಿಗ್ಗೆ",
    afternoon: "ಮಧ್ಯಾಹ್ನ",
    evening: "ಸಂಜೆ",
    night: "ರಾತ್ರಿ",
    od: "ದಿನಕ್ಕೆ 1 ಬಾರಿ",
    bd: "ದಿನಕ್ಕೆ 2 ಬಾರಿ",
    tds: "ದಿನಕ್ಕೆ 3 ಬಾರಿ",
    qid: "ದಿನಕ್ಕೆ 4 ಬಾರಿ",
    hs: "ಮಲಗುವ ಮೊದಲು",
    sos: "ಅಗತ್ಯವಿದ್ದಾಗ",
    stat: "ತಕ್ಷಣ",
  },
  mr: {
    after_food: "जेवणानंतर",
    before_food: "जेवणापूर्वी",
    with_food: "जेवणासोबत",
    empty_stomach: "रिकाम्या पोटी",
    morning: "सकाळी",
    afternoon: "दुपारी",
    evening: "संध्याकाळी",
    night: "रात्री",
    od: "दिवसातून 1 वेळा",
    bd: "दिवसातून 2 वेळा",
    tds: "दिवसातून 3 वेळा",
    qid: "दिवसातून 4 वेळा",
    hs: "झोपण्यापूर्वी",
    sos: "गरजेनुसार",
    stat: "तात्काळ",
  },
  gu: {
    after_food: "જમ્યા પછી",
    before_food: "જમ્યા પહેલાં",
    with_food: "જમવા સાથે",
    empty_stomach: "ખાલી પેટે",
    morning: "સવારે",
    afternoon: "બપોરે",
    evening: "સાંજે",
    night: "રાત્રે",
    od: "દિવસમાં 1 વખત",
    bd: "દિવસમાં 2 વખત",
    tds: "દિવસમાં 3 વખત",
    qid: "દિવસમાં 4 વખત",
    hs: "સૂતા પહેલાં",
    sos: "જરૂર પડે ત્યારે",
    stat: "તરત જ",
  },
  bn: {
    after_food: "খাওয়ার পরে",
    before_food: "খাওয়ার আগে",
    with_food: "খাওয়ার সাথে",
    empty_stomach: "খালি পেটে",
    morning: "সকালে",
    afternoon: "দুপুরে",
    evening: "সন্ধ্যায়",
    night: "রাতে",
    od: "দিনে ১ বার",
    bd: "দিনে ২ বার",
    tds: "দিনে ৩ বার",
    qid: "দিনে ৪ বার",
    hs: "ঘুমানোর আগে",
    sos: "প্রয়োজনে",
    stat: "তাৎক্ষণিকভাবে",
  },
  ml: {
    after_food: "ഭക്ഷണത്തിന് ശേഷം",
    before_food: "ഭക്ഷണത്തിന് മുമ്പ്",
    with_food: "ഭക്ഷണത്തോടൊപ്പം",
    empty_stomach: "വെറും വയറ്റിൽ",
    morning: "രാവിലെ",
    afternoon: "ഉച്ചയ്ക്ക്",
    evening: "വൈകുന്നേരം",
    night: "രാത്രി",
    od: "ദിവസത്തിൽ 1 തവണ",
    bd: "ദിവസത്തിൽ 2 തവണ",
    tds: "ദിവസത്തിൽ 3 തവണ",
    qid: "ദിവസത്തിൽ 4 തവണ",
    hs: "ഉറങ്ങുന്നതിന് മുമ്പ്",
    sos: "ആവശ്യമുള്ളപ്പോൾ",
    stat: "ഉടനെ",
  },
};

interface StructuredInstruction {
  food_timing?: string;
  time_slots?: string[];
  notes?: string;
  text?: string;
}

/** Parses structured Rx instruction JSON safely when stored as a serialized object. */
function parseStructured(raw: string): StructuredInstruction | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (typeof parsed !== "object" || parsed === null) return null;
    return parsed as StructuredInstruction;
  } catch {
    return null;
  }
}

/** Translates a standard frequency code (`OD`, `BD`, `1-0-1`, etc.) to the selected language. */
export function formatFrequencyLocalized(frequency: string, lang: RxPrintLanguage): string {
  const d = DICT[lang];
  const norm = frequency.trim().toUpperCase();
  const freqMap: Record<string, string> = {
    OD: d.od,
    QD: d.od,
    "1-0-0": `${d.od} (${d.morning})`,
    "0-0-1": `${d.od} (${d.night})`,
    BD: d.bd,
    BID: d.bd,
    "1-0-1": `${d.bd} (${d.morning}, ${d.night})`,
    TDS: d.tds,
    TID: d.tds,
    "1-1-1": `${d.tds} (${d.morning}, ${d.afternoon}, ${d.night})`,
    QID: d.qid,
    HS: d.hs,
    SOS: d.sos,
    PRN: d.sos,
    STAT: d.stat,
  };
  const translated = freqMap[norm];
  if (!translated) return frequency;
  return lang === "en" ? `${frequency} (${translated})` : `${frequency} · ${translated}`;
}

/** Formats parsed structured instruction fields into the chosen language. */
function formatStructuredInstruction(structured: StructuredInstruction, d: LangStrings): string {
  const parts: string[] = [];
  const slots = (structured.time_slots ?? []).map(
    (s) =>
      d[
        s.toLowerCase() as keyof Pick<LangStrings, "morning" | "afternoon" | "evening" | "night">
      ] ?? s,
  );
  if (slots.length > 0) parts.push(slots.join(", "));
  const timingKey = structured.food_timing?.toLowerCase() as
    | keyof Pick<LangStrings, "after_food" | "before_food" | "with_food" | "empty_stomach">
    | undefined;
  if (timingKey) parts.push(d[timingKey] ?? structured.food_timing?.replace(/_/g, " ") ?? "");
  const extra = structured.notes?.trim() || structured.text?.trim();
  if (extra) parts.push(extra);
  return parts.length > 0 ? parts.join(" · ") : "—";
}

/**
 * Formats a prescription item's raw instruction string (JSON or plain text) into clean,
 * human-readable instructions in the chosen print language.
 */
export function formatInstructionLocalized(
  raw: string | null | undefined,
  lang: RxPrintLanguage,
): string {
  if (!raw?.trim()) return "—";
  const d = DICT[lang];
  const structured = parseStructured(raw);
  if (structured) return formatStructuredInstruction(structured, d);
  const key = raw.trim().toLowerCase().replace(/\s+/g, "_") as keyof Pick<
    LangStrings,
    "after_food" | "before_food" | "with_food" | "empty_stomach"
  >;
  return d[key] ?? raw.trim();
}
