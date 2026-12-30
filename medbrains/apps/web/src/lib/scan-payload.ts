/** Maximum raw scan payload length accepted for classification. */
export const MAX_SCAN_PAYLOAD_LENGTH = 8192;

/** Discriminated union of payloads from barcode, QR, and card scanners. */
export type ScanPayload =
  | { kind: "mb_patient"; uhid: string; raw: string }
  | { kind: "mb_visit"; id: string; raw: string }
  | { kind: "mb_rx"; id: string; raw: string }
  | { kind: "mb_lab_sample"; sample: string; raw: string }
  | { kind: "mb_invoice"; id: string; raw: string }
  | { kind: "device_bind"; url: string; raw: string }
  | { kind: "abha_qr"; raw: string }
  | { kind: "aadhaar_secure_qr"; length: number }
  | { kind: "gs1_barcode"; raw: string }
  | { kind: "event_token"; token: string; raw: string }
  | { kind: "plain_uhid_or_code"; code: string; raw: string }
  | { kind: "unknown"; raw: string };

const MB_PREFIX = /^mb:(p|v|rx|lab|inv):([^\r\n]+)$/i;
const DEVICE_BIND = /^medbrains:\/\/bind\?.+/i;
const AADHAAR_SECURE_QR = /^\d{50,}$/;
const GS1_BARCODE = /^(?:\](?:C1|d2).+|\(01\).+|01\d{14}(?:17|10).*)/;
const EVENT_TOKEN = /^[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}$/;
const PLAIN_CODE = /^[A-Za-z0-9/_-]{3,32}$/;
const ABHA_QR_KEYS = ["hidn", "hid", "healthIdNumber", "phr"] as const;

/** True when a char code is ASCII whitespace, a C0/DEL control char, or a BOM. */
function isEdgeControlChar(code: number): boolean {
  return code <= 0x20 || code === 0x7f || code === 0xfeff;
}

/** Trim leading and trailing whitespace and control characters safely. */
function trimControlEdges(input: string): string {
  const trimmed = input.trim();
  let start = 0;
  let end = trimmed.length;
  while (start < end && isEdgeControlChar(trimmed.charCodeAt(start))) start += 1;
  while (end > start && isEdgeControlChar(trimmed.charCodeAt(end - 1))) end -= 1;
  return trimmed.slice(start, end);
}

/** Match MedBrains `MB:<kind>:<value>` prefixed scan codes. */
function classifyMbPrefix(cleaned: string): ScanPayload | null {
  const match = MB_PREFIX.exec(cleaned);
  if (!match?.[1] || !match[2]) return null;
  const value = match[2].trim();
  if (!value) return null;
  const tag = match[1].toLowerCase();
  if (tag === "p") return { kind: "mb_patient", uhid: value, raw: cleaned };
  if (tag === "v") return { kind: "mb_visit", id: value, raw: cleaned };
  if (tag === "rx") return { kind: "mb_rx", id: value, raw: cleaned };
  if (tag === "lab") return { kind: "mb_lab_sample", sample: value, raw: cleaned };
  return { kind: "mb_invoice", id: value, raw: cleaned };
}

/** True when the payload is a JSON object containing ABHA QR identity keys. */
function isAbhaQrJson(cleaned: string): boolean {
  if (!cleaned.startsWith("{") || !cleaned.endsWith("}")) return false;
  try {
    const parsed: unknown = JSON.parse(cleaned);
    if (typeof parsed !== "object" || parsed === null) return false;
    return ABHA_QR_KEYS.some((key) => key in parsed);
  } catch {
    return false;
  }
}

/** Classify a raw scanner string into a typed MedBrains scan payload. */
export function classifyScanPayload(raw: string): ScanPayload {
  if (raw.length > MAX_SCAN_PAYLOAD_LENGTH) {
    return { kind: "unknown", raw: trimControlEdges(raw.slice(0, MAX_SCAN_PAYLOAD_LENGTH)) };
  }
  const cleaned = trimControlEdges(raw);
  if (!cleaned) return { kind: "unknown", raw: "" };

  const prefixed = classifyMbPrefix(cleaned);
  if (prefixed) return prefixed;
  if (DEVICE_BIND.test(cleaned)) return { kind: "device_bind", url: cleaned, raw: cleaned };
  if (isAbhaQrJson(cleaned)) return { kind: "abha_qr", raw: cleaned };
  if (AADHAAR_SECURE_QR.test(cleaned)) {
    return { kind: "aadhaar_secure_qr", length: cleaned.length };
  }
  if (GS1_BARCODE.test(cleaned)) return { kind: "gs1_barcode", raw: cleaned };
  if (EVENT_TOKEN.test(cleaned)) return { kind: "event_token", token: cleaned, raw: cleaned };
  if (PLAIN_CODE.test(cleaned)) return { kind: "plain_uhid_or_code", code: cleaned, raw: cleaned };
  return { kind: "unknown", raw: cleaned };
}
