/**
 * Safe parser and downloader for ERP accounting export payloads (`MB-277`).
 *
 * Extracts TallyPrime XML, Zoho Books CSV, or SAP FI CSV payloads stored on
 * `ErpExportLog.payload` without unsafe type assertions.
 */

export interface ErpExportPayload {
  format: string;
  filename: string;
  mime_type: string;
  content: string;
  voucher_count: number;
  total_debit?: string;
  total_credit?: string;
  balanced?: boolean;
  duplicate_warning?: boolean;
}

/** Narrowly validates an unknown `ErpExportLog.payload` into a downloadable export object. */
export function parseErpExportPayload(raw: unknown): ErpExportPayload | null {
  if (typeof raw !== "object" || raw === null) return null;
  const rec = raw as Record<string, unknown>;
  if (
    typeof rec.content !== "string" ||
    typeof rec.filename !== "string" ||
    typeof rec.mime_type !== "string" ||
    rec.content.length === 0
  ) {
    return null;
  }
  return {
    format: typeof rec.format === "string" ? rec.format : "text",
    filename: rec.filename,
    mime_type: rec.mime_type,
    content: rec.content,
    voucher_count: typeof rec.voucher_count === "number" ? rec.voucher_count : 0,
    total_debit: typeof rec.total_debit === "string" ? rec.total_debit : undefined,
    total_credit: typeof rec.total_credit === "string" ? rec.total_credit : undefined,
    balanced: typeof rec.balanced === "boolean" ? rec.balanced : undefined,
    duplicate_warning:
      typeof rec.duplicate_warning === "boolean" ? rec.duplicate_warning : undefined,
  };
}

/** Triggers a browser file download for a validated ERP export payload. */
export function downloadErpExportPayload(payload: ErpExportPayload): void {
  const blob = new Blob([payload.content], { type: payload.mime_type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = payload.filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
