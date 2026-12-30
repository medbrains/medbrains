import type {
  MedicineDecision,
  Note,
  NoteType,
  SectionDecision,
  SessionView,
} from "@medbrains/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "@/components/ui";
import { clinicalNotesService } from "@/services/clinicalNotes.service";
import { dictationService } from "@/services/dictation.service";
import { audioDuration } from "./DictationToolbar";
import { useDictatedRxStore } from "./dictated-rx-store";
import { findOpenDraftNote, type SaveDraftResult, saveReviewedDraft } from "./save-reviewed-draft";
import { MAX_DICTATION_MS, type Recording, useRecorder } from "./useRecorder";

const MAX_UPLOAD_BYTES = 24 * 1024 * 1024;

/** Validates an uploaded audio file against size and duration limits; returns durationMs or null. */
async function validateUpload(file: File | null): Promise<number | null> {
  if (!file) return null;
  if (file.size > MAX_UPLOAD_BYTES) {
    toast.error("Upload a recording of 24 MB or less.", { title: "Recording too large" });
    return null;
  }
  const durationMs = await audioDuration(file);
  if (durationMs > MAX_DICTATION_MS) {
    toast.error("A dictation is at most 10 minutes.", { title: "Recording too long" });
    return null;
  }
  return durationMs;
}

/** Announces the save outcome and queues any accepted medicines onto the visit's Rx store. */
function notifySaveOutcome(
  result: SaveDraftResult,
  medicines: MedicineDecision[],
  activeSession: SessionView | null,
  encounterId: string,
  offerRx: (id: string, m: NonNullable<SessionView["draft"]>["medicines"][number]) => void,
) {
  for (const m of medicines) {
    const medicine = activeSession?.draft?.medicines[m.index];
    if (m.decision === "accepted" && medicine) offerRx(encounterId, medicine);
  }
  const saved = result.summary.status === "saved";
  toast.success(
    saved
      ? `Saved to ${result.noteTypeName}. Review and sign in Case sheet below.`
      : "Nothing from the dictation was kept.",
    { title: saved ? "Saved to your note" : "Dictation discarded" },
  );
}

/** Handles send, retry, and save mutations for a visit's dictation session. */
function useDictationMutations(opts: {
  encounterId: string;
  lang: string;
  notes: Note[];
  noteTypeCode: string;
  saveMode: "append" | "new";
  noteTypes: NoteType[];
  activeSession: SessionView | null;
  onSessionChange: (next: SessionView | null, dismissed: boolean) => void;
  onSavedLabel: (label: string) => void;
}) {
  const queryClient = useQueryClient();
  const offerRx = useDictatedRxStore((s) => s.offer);
  /** Invalidates the latest saved dictation session query for this encounter. */
  const invalidateLatest = () =>
    void queryClient.invalidateQueries({ queryKey: ["dictation-latest", opts.encounterId] });

  const send = useMutation({
    mutationFn: (input: Recording & { source: "recorded" | "uploaded" }) =>
      dictationService.createDictation(
        opts.encounterId,
        input.audio,
        input.durationMs,
        input.source,
        opts.lang,
      ),
    onSuccess: (next) => {
      opts.onSessionChange(next, false);
      invalidateLatest();
    },
    onError: (error: Error) => toast.error(error.message, { title: "Dictation not sent" }),
  });

  const retry = useMutation({
    mutationFn: (id: string) => dictationService.retryDictation(id),
    onSuccess: (next) => {
      opts.onSessionChange(next, false);
      invalidateLatest();
    },
    onError: (error: Error) => toast.error(error.message, { title: "Not tried again" }),
  });

  const save = useMutation({
    mutationFn: (input: { sections: SectionDecision[]; medicines: MedicineDecision[] }) => {
      if (!opts.activeSession) throw new Error("No dictation to save");
      return saveReviewedDraft({
        encounterId: opts.encounterId,
        session: opts.activeSession,
        notes: opts.notes,
        noteTypeCode: opts.noteTypeCode,
        saveMode: opts.saveMode,
        noteTypes: opts.noteTypes,
        ...input,
      });
    },
    onSuccess: (result, input) => {
      notifySaveOutcome(result, input.medicines, opts.activeSession, opts.encounterId, offerRx);
      void queryClient.invalidateQueries({ queryKey: ["clinical-notes", opts.encounterId] });
      invalidateLatest();
      if (result.summary.status === "saved") opts.onSavedLabel(result.noteTypeName);
      opts.onSessionChange(null, true);
    },
    onError: (error: Error) => toast.error(error.message, { title: "Not saved" }),
  });

  return { send, retry, save };
}

/** Queries the encounter's note types and latest dictation session. */
function useDictationQueries(encounterId: string, enabled: boolean) {
  const noteTypesQuery = useQuery({
    queryKey: ["note-types", encounterId],
    queryFn: () => clinicalNotesService.listNoteTypes(encounterId),
    enabled,
    staleTime: 300_000,
  });
  const latestQuery = useQuery({
    queryKey: ["dictation-latest", encounterId],
    queryFn: () => dictationService.getLatestDictation(encounterId),
    enabled,
    staleTime: 30_000,
  });
  const noteTypes = Array.isArray(noteTypesQuery.data) ? noteTypesQuery.data : [];
  const latestSaved = latestQuery.data ?? null;
  return { noteTypes, latestSaved };
}

/** Encapsulates dictation queries, recording, hands-free mode, uploading, retrying, and saving. */
export function useDictationSession(encounterId: string, notes: Note[], enabled: boolean) {
  const queuedRxCount = useDictatedRxStore((s) => s.byEncounter[encounterId]?.length ?? 0);
  const [session, setSession] = useState<SessionView | null>(null);
  const [dismissedLatest, setDismissedLatest] = useState(false);
  // world-ok: default AWS Transcribe BCP-47 speech language pair
  const [lang, setLang] = useState("ta-IN,en-IN");
  const [handsFree, setHandsFree] = useState(false);
  const [noteTypeCode, setNoteTypeCode] = useState("consultation");
  const [saveMode, setSaveMode] = useState<"append" | "new">("append");
  const [savedNoteLabel, setSavedNoteLabel] = useState<string | undefined>(undefined);
  const { noteTypes, latestSaved } = useDictationQueries(encounterId, enabled);

  const activeSession =
    session ?? (!dismissedLatest && latestSaved?.status === "drafted" ? latestSaved : null);

  const { send, retry, save } = useDictationMutations({
    encounterId,
    lang,
    notes,
    noteTypeCode,
    saveMode,
    noteTypes,
    activeSession,
    onSessionChange: (next, dismissed) => {
      setSession(next);
      setDismissedLatest(dismissed);
    },
    onSavedLabel: setSavedNoteLabel,
  });

  const recorder = useRecorder((r) => send.mutate({ ...r, source: "recorded" }), { handsFree });
  /** Clears the active dictation session and dismisses any restored draft. */
  const clear = () => {
    setSession(null);
    setDismissedLatest(true);
  };

  return {
    lang,
    setLang,
    handsFree,
    setHandsFree,
    noteTypeCode,
    setNoteTypeCode,
    saveMode,
    setSaveMode,
    noteTypes,
    latestSaved,
    activeSession,
    savedNoteLabel,
    queuedRxCount,
    openDraft: findOpenDraftNote(notes, noteTypeCode),
    busy: send.isPending || retry.isPending,
    saving: save.isPending,
    recorder,
    upload: async (file: File | null) => {
      const durationMs = await validateUpload(file);
      if (file && durationMs !== null) send.mutate({ audio: file, durationMs, source: "uploaded" });
    },
    startFreshRecording: () => {
      clear();
      void recorder.start();
    },
    reopenForNoteType: (code: string) => {
      if (!latestSaved?.draft) return;
      setNoteTypeCode(code);
      setSaveMode("new");
      setSession(latestSaved);
    },
    dismiss: clear,
    retrySession: (id: string) => retry.mutate(id),
    saveSession: (sections: SectionDecision[], medicines: MedicineDecision[]) =>
      save.mutate({ sections, medicines }),
  };
}
