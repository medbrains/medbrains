import type {
  MedicineDecision,
  Note,
  NoteType,
  ReviewSummary,
  SectionDecision,
  SessionView,
} from "@medbrains/types";
import { aiDraftToHtml } from "@/components/Clinical/case-sheet/AiDraftInsert";
import { clinicalNotesService } from "@/services/clinicalNotes.service";
import { dictationService } from "@/services/dictation.service";

export interface ReviewedDraft {
  encounterId: string;
  session: SessionView;
  sections: SectionDecision[];
  medicines: MedicineDecision[];
  /** The visit's notes as the case sheet has them. */
  notes: Note[];
  /** Target note type code (defaults to `"consultation"`). */
  noteTypeCode?: string;
  /** Whether to append to an existing open draft of that type or start a fresh note. */
  saveMode?: "append" | "new";
  /** Available note types on this visit, used to map SOAP sections onto non-SOAP note types. */
  noteTypes?: NoteType[];
}

export interface SaveDraftResult {
  summary: ReviewSummary;
  noteId: string | null;
  noteTypeCode: string;
  noteTypeName: string;
  acceptedSections: number;
  acceptedMedicines: number;
}

/** Finds the doctor's own unsigned draft note of `noteTypeCode` on this visit, if one is open. */
export function findOpenDraftNote(notes: Note[], noteTypeCode: string): Note | undefined {
  return notes.find((n) => n.is_mine && n.note_type_code === noteTypeCode && n.status === "draft");
}

/** Groups accepted sections onto matching target note codes, folding any unmatched codes into the primary section. */
function groupByTargetCode(note: Note, kept: SectionDecision[], session: SessionView) {
  const noteCodes = new Set(note.sections.map((s) => s.code));
  const titleByCode = new Map((session.draft?.sections ?? []).map((s) => [s.code, s.title]));
  const fallbackCode = note.sections[0]?.code ?? kept[0]?.code ?? "subjective";
  const byCode = new Map<string, string[]>();

  for (const s of kept) {
    const matchesTarget = noteCodes.size === 0 || noteCodes.has(s.code);
    const targetCode = matchesTarget ? s.code : fallbackCode;
    const body = matchesTarget
      ? (s.text ?? "")
      : `${titleByCode.get(s.code) ?? s.code}: ${s.text ?? ""}`;
    const list = byCode.get(targetCode) ?? [];
    list.push(body);
    byCode.set(targetCode, list);
  }
  return byCode;
}

/** Formats grouped section chunks into HTML patches appended after existing draft text. */
function buildSectionPatches(note: Note, kept: SectionDecision[], session: SessionView) {
  const byCode = groupByTargetCode(note, kept, session);
  return [...byCode.entries()].map(([code, chunks]) => {
    const existing = note.sections.find((n) => n.code === code)?.text ?? "";
    const joined = chunks.filter((c) => c.trim().length > 0).join("\n\n");
    return { code, text: `${existing}${aiDraftToHtml(joined)}`, ai_accepted: true };
  });
}

/**
 * Saves accepted sections into the chosen note type (appending to an open draft or
 * creating a new draft note), records every clinician decision, and returns handoff metadata.
 */
export async function saveReviewedDraft(input: ReviewedDraft): Promise<SaveDraftResult> {
  const noteTypeCode = input.noteTypeCode ?? "consultation";
  const saveMode = input.saveMode ?? "append";
  const noteTypeName =
    input.noteTypes?.find((t) => t.code === noteTypeCode)?.name ?? "Consultation note";
  const kept = input.sections.filter((s) => s.decision === "accepted" && s.text?.trim());
  const acceptedMedicines = input.medicines.filter((m) => m.decision === "accepted").length;

  let noteId: string | null = null;
  if (kept.length > 0) {
    const existingDraft =
      saveMode === "append" ? findOpenDraftNote(input.notes, noteTypeCode) : undefined;
    const note =
      existingDraft ??
      (await clinicalNotesService.createNote(input.encounterId, {
        note_type_code: noteTypeCode,
      }));
    await clinicalNotesService.saveNoteDraft(
      note.id,
      buildSectionPatches(note, kept, input.session),
    );
    noteId = note.id;
  }

  const summary = await dictationService.reviewDictation(input.session.id, {
    note_id: noteId,
    sections: input.sections,
    medicines: input.medicines,
  });

  return {
    summary,
    noteId,
    noteTypeCode,
    noteTypeName,
    acceptedSections: kept.length,
    acceptedMedicines,
  };
}
