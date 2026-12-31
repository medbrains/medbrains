/**
 * State and clinical action handlers for DocTalk's 4-step EmrScreen consultation workflow.
 */
import { useDisclosure } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import { IconCheck, IconSparkles } from "@tabler/icons-react";
import { createElement, useRef, useState } from "react";
import {
  type ClinicalTemplate,
  detectAllergyClash,
  extractClinicalFromTranscript,
} from "../data/clinicalHelpers";
import { SPECIALTY_PACKS } from "../data/packs";
import type { MedBrainsVoiceDraft } from "../services/sync.service";
import { useClinicStore } from "../store/clinicStore";
import type { CaseSheetRecord, ConsultRecording } from "../store/clinicTypes";
import {
  type SpeechRecognitionLike,
  startLiveDictation,
  transcribeSavedClip,
} from "./emrDictationHelper";

export interface UseEmrDraftParams {
  selectedVisitId: string;
  initialOpenVideo: boolean;
  isCloudActive: boolean;
  onRequireAuth?: () => void;
  onSelectVisit: (id: string) => void;
}

/** Filters candidate medications against patient allergies and returns safe drugs plus conflicts. */
function filterAllergySafeMeds(meds: string[], allergies: string[]) {
  const safeMeds: string[] = [];
  const blocked: string[] = [];
  for (const med of meds) {
    const clash = detectAllergyClash(med, allergies);
    if (clash) blocked.push(`${med} (${clash})`);
    else safeMeds.push(med);
  }
  return { safeMeds, blocked };
}

/** Manages draft vitals, transcript, dictation, allergy-checked e-Rx, and signing for EmrScreen. */
export function useEmrDraft({
  selectedVisitId,
  initialOpenVideo,
  isCloudActive,
  onRequireAuth,
  onSelectVisit,
}: UseEmrDraftParams) {
  const clinic = useClinicStore((s) => s.clinic);
  const visits = useClinicStore((s) => s.visits);
  const caseSheets = useClinicStore((s) => s.caseSheets);
  const pharmacy = useClinicStore((s) => s.pharmacy);
  const labs = useClinicStore((s) => s.labs);
  const bills = useClinicStore((s) => s.bills);
  const catalogMeds = useClinicStore((s) => s.catalogMeds);
  const catalogLabs = useClinicStore((s) => s.catalogLabs);
  const addAllergyToVisit = useClinicStore((s) => s.addAllergyToVisit);
  const removeAllergyFromVisit = useClinicStore((s) => s.removeAllergyFromVisit);
  const updateVisitRecordingTranscript = useClinicStore((s) => s.updateVisitRecordingTranscript);
  const signCaseSheet = useClinicStore((s) => s.signCaseSheet);

  const activeVisit = visits.find((v) => v.id === selectedVisitId) ?? visits[0];
  const specPack = SPECIALTY_PACKS[clinic.specialty];
  const recordings = activeVisit?.recordings ?? [];

  const [step, setStep] = useState<number>(initialOpenVideo ? 0 : 2);
  const [newAllergy, setNewAllergy] = useState("");
  const [transcript, setTranscript] = useState(activeVisit?.transcript ?? "");
  const [speechLang, setSpeechLang] = useState(clinic.telehealth?.captionLang ?? "en-IN"); // world-ok: default dictation locale
  const [listening, setListening] = useState(false);
  const [transcribingRecId, setTranscribingRecId] = useState<string | null>(null);
  const [remoteEncounterId, setRemoteEncounterId] = useState<string | undefined>(undefined);
  const [converterOpened, { open: openConverter, close: closeConverter }] = useDisclosure(false);
  const [rawModalOpened, { open: openRawModal, close: closeRawModal }] = useDisclosure(false);
  const [exportTarget, setExportTarget] = useState<CaseSheetRecord | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const [vitals, setVitals] = useState("");
  const [specialtyNote, setSpecialtyNote] = useState("");
  const [assessment, setAssessment] = useState("");
  const [plan, setPlan] = useState("");
  const [followUp, setFollowUp] = useState("None");
  const [autoBill, setAutoBill] = useState(true);
  const [pickedMed, setPickedMed] = useState<string | null>(null);
  const [pickedLab, setPickedLab] = useState<string | null>(null);
  const [stagedMeds, setStagedMeds] = useState<string[]>([]);
  const [stagedLabs, setStagedLabs] = useState<string[]>([]);
  const [clashWarning, setClashWarning] = useState<string | null>(null);

  /** Resets clinical draft fields cleanly after switching visits or signing. */
  function clearDraftFields() {
    setVitals("");
    setSpecialtyNote("");
    setAssessment("");
    setPlan("");
    setFollowUp("None");
    setStagedMeds([]);
    setStagedLabs([]);
  }

  /** Switches active patient and resets clinical draft inputs cleanly. */
  function handleVisitChange(nextId: string | null) {
    if (!nextId) return;
    onSelectVisit(nextId);
    const hit = visits.find((v) => v.id === nextId);
    setTranscript(hit?.transcript ?? "");
    clearDraftFields();
    setClashWarning(null);
  }

  /** Applies an optional protocol template with full drug-allergy checks. */
  function applyTemplate(tpl: ClinicalTemplate) {
    setVitals(tpl.vitals);
    setAssessment(tpl.assessment);
    setPlan(tpl.plan);
    setFollowUp(tpl.followUp);
    const { safeMeds, blocked } = filterAllergySafeMeds(tpl.meds, activeVisit?.allergies ?? []);
    setStagedMeds(safeMeds);
    setStagedLabs(tpl.labs);
    setClashWarning(
      blocked.length > 0 ? `Blocked template drugs due to allergy: ${blocked.join(", ")}` : null,
    );
  }

  /** Toggles live browser speech-to-text dictation directly into the Raw Transcript pane. */
  function toggleDictation() {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const rec = startLiveDictation(
      speechLang,
      (line) => setTranscript((prev) => `${prev ? `${prev}\n` : ""}${line}`),
      () => setListening(false),
    );
    if (rec) {
      recognitionRef.current = rec;
      setListening(true);
    }
  }

  /** Applies an AWS Transcribe + Amazon Bedrock draft into Raw Transcript and Case Sheet. */
  function handleMedBrainsVoiceDraft(draft: MedBrainsVoiceDraft) {
    if (draft.transcript) {
      setTranscript((prev) => (prev ? `${prev}\n${draft.transcript}` : draft.transcript));
    }
    if (draft.assessment) setAssessment(draft.assessment);
    if (draft.plan) setPlan(draft.plan);
    const { safeMeds, blocked } = filterAllergySafeMeds(draft.meds, activeVisit?.allergies ?? []);
    if (blocked.length > 0) {
      setClashWarning(`Blocked voice-drafted ${blocked.join(", ")} due to recorded allergy.`);
    }
    if (safeMeds.length > 0) setStagedMeds(safeMeds);
    if (draft.labs.length > 0) setStagedLabs(draft.labs);
  }

  /** Re-transcribes any saved audio clip via MedBrains AWS Transcribe + Amazon Bedrock. */
  function handleTranscribeClip(rec: ConsultRecording) {
    if (!activeVisit) return;
    void transcribeSavedClip({
      clinic,
      visit: activeVisit,
      rec,
      speechLang,
      remoteEncounterId,
      isCloudActive,
      onRequireAuth,
      setTranscribingRecId,
      setRemoteEncounterId,
      updateVisitRecordingTranscript,
      onDraftReady: handleMedBrainsVoiceDraft,
    });
  }

  /** Extracts stated vitals and conservative keyword hints into Step 3 without inventing facts. */
  function handleExtractAndGoToCaseSheet() {
    if (!transcript.trim()) {
      notifications.show({
        title: "No transcript text yet",
        message: "Click Transcribe (AWS) on a recording or use Live Dictate first.",
        color: "orange",
      });
      return;
    }
    const draft = extractClinicalFromTranscript(transcript);
    if (draft.vitals) setVitals(draft.vitals);
    if (draft.assessment) setAssessment(draft.assessment);
    if (draft.plan) setPlan(draft.plan);
    const { safeMeds, blocked } = filterAllergySafeMeds(
      draft.suggestedMeds,
      activeVisit?.allergies ?? [],
    );
    if (blocked.length > 0) {
      setClashWarning(`Blocked keyword draft ${blocked.join(", ")} due to recorded allergy.`);
    }
    if (safeMeds.length > 0) setStagedMeds(safeMeds);
    if (draft.suggestedLabs.length > 0) setStagedLabs(draft.suggestedLabs);
    setStep(2);
    const matched = Boolean(
      draft.vitals || draft.assessment || safeMeds.length || draft.suggestedLabs.length,
    );
    notifications.show({
      title: matched ? "Keyword draft (verify)" : "No keyword template matched",
      message: matched
        ? "Verify extracted vitals, findings, Rx & labs before signing."
        : "Enter vitals, assessment, Rx & labs manually or use AWS AI draft.",
      color: matched ? "grape" : "orange",
      icon: createElement(IconSparkles, { size: 16 }),
    });
  }

  /** Adds a medicine from the clinic catalog after verifying drug-allergy safety. */
  function handleAddMed() {
    if (!pickedMed || !activeVisit) return;
    const clash = detectAllergyClash(pickedMed, activeVisit.allergies);
    if (clash) {
      setClashWarning(
        `ALLERGY CLASH BLOCKED: "${pickedMed}" conflicts with patient allergy "${clash}".`,
      );
      return;
    }
    setClashWarning(null);
    if (!stagedMeds.includes(pickedMed)) setStagedMeds([...stagedMeds, pickedMed]);
  }

  /** Signs the case sheet, dispatches Rx + Labs + Bill, and advances to Step 4 Archive. */
  function handleSign(e: React.FormEvent) {
    e.preventDefault();
    if (!activeVisit) return;
    const sheet = signCaseSheet(
      {
        visitId: activeVisit.id,
        patient: `${activeVisit.patient} (${activeVisit.ageSex})`,
        allergies: activeVisit.allergies,
        vitals,
        specialtyNote,
        assessment,
        plan,
        meds: stagedMeds,
        labs: stagedLabs,
      },
      { followUpLabel: followUp, autoBill },
    );
    clearDraftFields();
    setStep(3);
    notifications.show({
      title: "Case Sheet Signed & Dispatched",
      message: `Dispatched ${sheet.meds.length} Rx, ${sheet.labs.length} Labs${autoBill ? " & front-desk bill" : ""}.`,
      color: "green",
      icon: createElement(IconCheck, { size: 16 }),
    });
  }

  /** Adds the typed allergy tag onto the active visit and clears the input box. */
  function handleAddAllergy() {
    if (!activeVisit || !newAllergy.trim()) return;
    addAllergyToVisit(activeVisit.id, newAllergy);
    setNewAllergy("");
  }

  const latestSheet = caseSheets[0];
  const today = new Date().toISOString().slice(0, 10);
  const liveExportSheet: CaseSheetRecord = activeVisit
    ? {
        id: latestSheet?.visitId === activeVisit.id ? latestSheet.id : `draft-${activeVisit.id}`,
        visitId: activeVisit.id,
        date: today,
        patient: `${activeVisit.patient} (${activeVisit.ageSex})`,
        allergies: activeVisit.allergies,
        vitals,
        specialtyNote,
        assessment,
        plan,
        meds: stagedMeds.length > 0 ? stagedMeds : (latestSheet?.meds ?? []),
        labs: stagedLabs.length > 0 ? stagedLabs : (latestSheet?.labs ?? []),
      }
    : (latestSheet ?? {
        id: "draft",
        visitId: "v",
        date: today,
        patient: "Patient",
        allergies: [],
        vitals,
        specialtyNote,
        assessment,
        plan,
        meds: stagedMeds,
        labs: stagedLabs,
      });

  return {
    clinic,
    visits,
    caseSheets,
    pharmacy,
    labs,
    bills,
    catalogMeds,
    catalogLabs,
    activeVisit,
    specPack,
    recordings,
    step,
    setStep,
    newAllergy,
    setNewAllergy,
    transcript,
    setTranscript,
    speechLang,
    setSpeechLang,
    listening,
    transcribingRecId,
    converterOpened,
    openConverter,
    closeConverter,
    rawModalOpened,
    openRawModal,
    closeRawModal,
    exportTarget,
    setExportTarget,
    vitals,
    setVitals,
    specialtyNote,
    setSpecialtyNote,
    assessment,
    setAssessment,
    plan,
    setPlan,
    followUp,
    setFollowUp,
    autoBill,
    setAutoBill,
    pickedMed,
    setPickedMed,
    pickedLab,
    setPickedLab,
    stagedMeds,
    setStagedMeds,
    stagedLabs,
    setStagedLabs,
    clashWarning,
    latestSheet,
    liveExportSheet,
    removeAllergyFromVisit,
    handleAddAllergy,
    handleVisitChange,
    applyTemplate,
    toggleDictation,
    handleMedBrainsVoiceDraft,
    handleTranscribeClip,
    handleExtractAndGoToCaseSheet,
    handleAddMed,
    handleSign,
  };
}
