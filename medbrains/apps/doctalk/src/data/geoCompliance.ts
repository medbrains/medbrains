/**
 * NMC / DCI / SLMC ethical compliance guard, Haversine geo-distance calculator,
 * vernacular health education card templates (EN / TA / HI / SI), Google Business Profile
 * factual copy kit, and Physician/MedicalClinic JSON-LD builder.
 */
import type { ClinicProfile } from "../store/clinicTypes";
import { COUNTRY_PACKS, SPECIALTY_PACKS } from "./packs";

export type VernacularLang = "en" | "ta" | "hi" | "si";

export interface ComplianceIssue {
  matched: string;
  reason: string;
  fix: string;
}

const BANNED_RULES: Array<{ pattern: RegExp; reason: string; fix: string }> = [
  {
    pattern: /\b(best|no\.?\s*1|number\s*one|top\s+rated|leading)\b/i,
    reason: "NMC/DCI/SLMC ban comparative superlatives in doctor profiles.",
    fix: "Use factual qualifications, years of experience, and registered specialty instead.",
  },
  {
    pattern: /\b(guaranteed|100%\s*(cure|success|painless)|miracle\s*cure)\b/i,
    reason: "Outcome guarantees violate medical ethics and the Drugs & Magic Remedies Act.",
    fix: "Describe evidence-based clinical procedures factually without outcome promises.",
  },
  {
    pattern: /\b(\d+%\s*off|discount|cashback|free\s+offer|coupon|limited\s*time\s*deal)\b/i,
    reason: "Promotional discounts and inducements count as prohibited patient solicitation.",
    fix: "State transparent standard consultation fees and factual community camp timings only.",
  },
];

/** Audits clinic bio or social copy against India NMC/DCI and Sri Lanka SLMC ethics rules. */
export function auditNmcCompliance(text: string): ComplianceIssue[] {
  const issues: ComplianceIssue[] = [];
  for (const rule of BANNED_RULES) {
    const m = text.match(rule.pattern);
    if (m?.[0]) {
      issues.push({ matched: m[0], reason: rule.reason, fix: rule.fix });
    }
  }
  return issues;
}

/** Computes great-circle distance in kilometers between two GPS coordinates (Haversine). */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  /** Converts degrees to radians for spherical distance calculation. */
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const r = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(r * c * 10) / 10;
}

/** Builds a factual, NMC-compliant Google Business Profile description and service list. */
export function buildGoogleBusinessKit(
  clinic: ClinicProfile,
  services: string[],
  publicUrl: string,
): { description: string; servicesLine: string } {
  const pack = COUNTRY_PACKS[clinic.country];
  const spec = SPECIALTY_PACKS[clinic.specialty];
  const area = [clinic.locality, clinic.city, clinic.postalCode].filter(Boolean).join(", ");
  const qual = clinic.qualification ? ` (${clinic.qualification})` : "";
  const reg = clinic.regNumber ? ` · Reg. ${clinic.regNumber}` : "";

  const description = [
    `${clinic.name}${area ? ` in ${area}` : ""} provides ${spec.title} OPD consultations and video telehealth.`,
    `Attending Clinician: ${clinic.doctor}${qual}${reg}.`,
    `OPD Hours: ${clinic.opdMorning} & ${clinic.opdEvening} · Standard Consult Fee: ${pack.symbol}${clinic.consultFee}.`,
    ...(clinic.languages ? [`Languages Spoken: ${clinic.languages}.`] : []),
    `Direct online booking: ${publicUrl}`,
  ].join(" ");

  return {
    description,
    servicesLine: services.slice(0, 12).join(" · ") || spec.title,
  };
}

/** Generates NMC-permitted factual health education posts in EN, Tamil, Hindi, or Sinhala. */
export function buildVernacularHealthCard(
  lang: VernacularLang,
  clinic: ClinicProfile,
  publicUrl: string,
): { label: string; title: string; body: string } {
  const area = [clinic.locality, clinic.city].filter(Boolean).join(", ");
  const reg = clinic.regNumber ? ` (Reg: ${clinic.regNumber})` : "";
  const isDental = clinic.specialty === "dental";

  if (lang === "ta") {
    return {
      label: "தமிழ் (Tamil)",
      title: isDental ? "பல் ஆரோக்கிய விழிப்புணர்வு குறிப்பு" : "குடும்ப நல விழிப்புணர்வு குறிப்பு",
      body: [
        isDental
          ? "தினமும் இருமுறை பல் துலக்குதல் மற்றும் 6 மாதத்திற்கு ஒருமுறை பல் பரிசோதனை செய்வது ஈறு நோய்கள் மற்றும் பல் சொத்தையைத் தடுக்க உதவும்."
          : "காய்ச்சல் 3 நாட்களுக்கு மேல் நீடித்தாலோ அல்லது மூச்சுத்திணறல் இருந்தாலோ தாமதிக்காமல் மருத்துவர் ஆலோசனை பெறுவது அவசியம்.",
        "",
        `மருத்துவர்: ${clinic.doctor}${reg}`,
        `மருத்துவமனை: ${clinic.name}${area ? `, ${area}` : ""}`,
        `நேரம்: ${clinic.opdMorning} · ${clinic.opdEvening}`,
        `நேரடி முன்பதிவு / வீடியோ ஆலோசனை: ${publicUrl}`,
      ].join("\n"),
    };
  }

  if (lang === "hi") {
    return {
      label: "हिन्दी (Hindi)",
      title: isDental ? "दंत स्वास्थ्य जागरूकता संदेश" : "परिवार स्वास्थ्य जागरूकता संदेश",
      body: [
        isDental
          ? "दिन में दो बार ब्रश करना और हर 6 महीने में नियमित दंत जांच कराना मसूड़ों की बीमारी और कैविटी से बचाव में सहायक है।"
          : "यदि बुखार 3 दिन से अधिक रहे या सांस लेने में कठिनाई हो, तो समय पर चिकित्सकीय परामर्श लेना आवश्यक है।",
        "",
        `चिकित्सक: ${clinic.doctor}${reg}`,
        `क्लिनिक: ${clinic.name}${area ? `, ${area}` : ""}`,
        `ओपीडी समय: ${clinic.opdMorning} · ${clinic.opdEvening}`,
        `ऑनलाइन अपॉइंटमेंट / वीडियो परामर्श: ${publicUrl}`,
      ].join("\n"),
    };
  }

  if (lang === "si") {
    return {
      label: "සිංහල (Sinhala)",
      title: isDental ? "දන්ත සෞඛ්‍ය දැනුවත් කිරීම" : "පවුලේ සෞඛ්‍ය දැනුවත් කිරීම",
      body: [
        isDental
          ? "දිනකට දෙවරක් දත් මැදීම සහ මාස 6කට වරක් දන්ත පරීක්ෂාවක් සිදු කිරීම මගින් විදුරුමස් රෝග සහ දත් දිරායාම වළක්වා ගත හැකිය."
          : "දින 3කට වඩා උණ පවතී නම් හෝ හුස්ම ගැනීමේ අපහසුතාවයක් ඇත්නම් නොපමාව වෛද්‍ය උපදෙස් ලබා ගන්න.",
        "",
        `වෛද්‍ය: ${clinic.doctor}${reg}`,
        `සායනය: ${clinic.name}${area ? `, ${area}` : ""}`,
        `වේලාවන්: ${clinic.opdMorning} · ${clinic.opdEvening}`,
        `වෙලාව වෙන්කරවා ගැනීම: ${publicUrl}`,
      ].join("\n"),
    };
  }

  return {
    label: "English",
    title: isDental ? "Preventive Dental Health Note" : "Public Health Awareness Note",
    body: [
      isDental
        ? "Preventive Care Note: Brushing twice daily with fluoride toothpaste and scheduling a routine dental check-up every 6 months helps detect cavities and gum inflammation early."
        : "Preventive Care Note: If fever lasts more than 3 days, or is accompanied by breathing difficulty or dehydration, seek timely clinical evaluation instead of self-medicating.",
      "",
      `Issued in public interest by: ${clinic.doctor}${reg}`,
      `Clinic: ${clinic.name}${area ? ` · ${area}` : ""}`,
      `OPD & Video Hours: ${clinic.opdMorning} · ${clinic.opdEvening}`,
      `Direct Booking & Timings: ${publicUrl}`,
    ].join("\n"),
  };
}

/** Builds Schema.org Physician + MedicalClinic JSON-LD for Google Search & Maps SEO. */
export function buildDoctorJsonLd(clinic: ClinicProfile, publicUrl: string): string {
  const spec = SPECIALTY_PACKS[clinic.specialty];
  const schema = {
    "@context": "https://schema.org",
    "@type": "MedicalClinic",
    name: clinic.name,
    url: publicUrl,
    medicalSpecialty: spec.title,
    telephone: clinic.phone || undefined,
    address: {
      "@type": "PostalAddress",
      streetAddress: clinic.address || undefined,
      addressLocality: clinic.locality || clinic.city || undefined,
      addressRegion: clinic.city || undefined,
      postalCode: clinic.postalCode || undefined,
      addressCountry: clinic.country,
    },
    ...(typeof clinic.lat === "number" && typeof clinic.lng === "number"
      ? {
          geo: {
            "@type": "GeoCoordinates",
            latitude: clinic.lat,
            longitude: clinic.lng,
          },
        }
      : {}),
    physician: {
      "@type": "Physician",
      name: clinic.doctor,
      identifier: clinic.regNumber || undefined,
      medicalSpecialty: spec.title,
    },
  };
  return JSON.stringify(schema);
}
