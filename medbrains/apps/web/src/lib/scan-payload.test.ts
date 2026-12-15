import { describe, expect, it } from "vitest";
import { classifyScanPayload, MAX_SCAN_PAYLOAD_LENGTH } from "./scan-payload";

describe("classifyScanPayload", () => {
  it("classifies MedBrains prefixed codes case-insensitively", () => {
    expect(classifyScanPayload("MB:P:RH-000111")).toEqual({
      kind: "mb_patient",
      uhid: "RH-000111",
      raw: "MB:P:RH-000111",
    });
    expect(classifyScanPayload("  mb:v:vis-42\r\n")).toEqual({
      kind: "mb_visit",
      id: "vis-42",
      raw: "mb:v:vis-42",
    });
    expect(classifyScanPayload("MB:RX:rx-9001")).toEqual({
      kind: "mb_rx",
      id: "rx-9001",
      raw: "MB:RX:rx-9001",
    });
    expect(classifyScanPayload("mb:lab:SMP-77")).toEqual({
      kind: "mb_lab_sample",
      sample: "SMP-77",
      raw: "mb:lab:SMP-77",
    });
    expect(classifyScanPayload("MB:INV:INV-2026-9")).toEqual({
      kind: "mb_invoice",
      id: "INV-2026-9",
      raw: "MB:INV:INV-2026-9",
    });
  });

  it("classifies device binding deep links", () => {
    const url = "medbrains://bind?token=abc123&station=opd-1";
    expect(classifyScanPayload(url)).toEqual({ kind: "device_bind", url, raw: url });
  });

  it("classifies ABHA QR JSON payloads and rejects unrelated JSON", () => {
    const hidn = JSON.stringify({ hidn: "12-3456-7890-1234", name: "Asha" });
    const phr = JSON.stringify({ phr: "asha@abdm" });
    expect(classifyScanPayload(`${hidn}\r\n`)).toEqual({ kind: "abha_qr", raw: hidn });
    expect(classifyScanPayload(phr)).toEqual({ kind: "abha_qr", raw: phr });
    expect(classifyScanPayload('{"unrelated":true}')).toEqual({
      kind: "unknown",
      raw: '{"unrelated":true}',
    });
    expect(classifyScanPayload("[1,2,3]")).toEqual({ kind: "unknown", raw: "[1,2,3]" });
    expect(classifyScanPayload("{broken")).toEqual({ kind: "unknown", raw: "{broken" });
  });

  it("classifies Aadhaar Secure QR without retaining raw PII", () => {
    const digits = "9".repeat(120);
    const result = classifyScanPayload(`\u0002${digits}\r\n`);
    expect(result).toEqual({ kind: "aadhaar_secure_qr", length: 120 });
    expect("raw" in result).toBe(false);
  });

  it("classifies GS1 barcode formats", () => {
    const samples = [
      "]C101089012345678901728063010LOT1",
      "]d2010890123456789010B42",
      "(01)08901234567890(17)280630(10)STENT99",
      "010890123456789017280630",
      "010890123456789010BATCH1",
    ];
    for (const sample of samples) {
      expect(classifyScanPayload(sample)).toEqual({ kind: "gs1_barcode", raw: sample });
    }
  });

  it("classifies compact JWS event tokens", () => {
    const token = "eyJhbGciOiJFUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3OCJ9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6y";
    expect(classifyScanPayload(token)).toEqual({ kind: "event_token", token, raw: token });
  });

  it("classifies plain hospital UHIDs and short codes", () => {
    expect(classifyScanPayload("RH-000111")).toEqual({
      kind: "plain_uhid_or_code",
      code: "RH-000111",
      raw: "RH-000111",
    });
    expect(classifyScanPayload("48345\r\n")).toEqual({
      kind: "plain_uhid_or_code",
      code: "48345",
      raw: "48345",
    });
  });

  it("falls back to unknown for empty, blank-prefixed, multiline, and oversized inputs", () => {
    expect(classifyScanPayload("")).toEqual({ kind: "unknown", raw: "" });
    expect(classifyScanPayload("   \r\n\t")).toEqual({ kind: "unknown", raw: "" });
    expect(classifyScanPayload("MB:P:   ")).toEqual({ kind: "unknown", raw: "MB:P:" });
    expect(classifyScanPayload("AB")).toEqual({ kind: "unknown", raw: "AB" });
    expect(classifyScanPayload("RH-001\nRH-002")).toEqual({
      kind: "unknown",
      raw: "RH-001\nRH-002",
    });

    const oversized = `MB:P:${"A".repeat(MAX_SCAN_PAYLOAD_LENGTH + 50)}`;
    const result = classifyScanPayload(oversized);
    expect(result.kind).toBe("unknown");
    if (result.kind === "unknown") {
      expect(result.raw.length).toBe(MAX_SCAN_PAYLOAD_LENGTH);
    }
  });
});
