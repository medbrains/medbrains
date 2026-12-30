/**
 * Shared TypeScript types and default telehealth settings for the DocTalk clinic store.
 */
import type { CatalogLab, CatalogMed, CountryCode, SpecialtySystem } from "../data/packs";

export interface TelehealthSettings {
  defaultMode: "google_meet" | "native_webrtc" | "meet_addon";
  videoProvider: "doctalk_meet" | "byo_google_meet" | "byo_teams" | "byo_zoom";
  byoMeetingUrl?: string;
  meetAccessType: "OPEN" | "TRUSTED";
  meetOpenStyle: "docked" | "tab";
  autoCaptions: boolean;
  captionLang: string;
  translatedCaptionsLang: string;
  meetAutoRecording: boolean;
  meetAutoTranscription: boolean;
  meetSmartNotes: boolean;
  autoStartVoiceAws: boolean;
  autoOpenWhatsAppInvite: boolean;
  startWithCameraOn: boolean;
  startWithMicOn: boolean;
  defaultDurationMins: number;
  defaultDictationLang: string;
}

export const DEFAULT_TELEHEALTH_SETTINGS: TelehealthSettings = {
  defaultMode: "google_meet",
  videoProvider: "doctalk_meet",
  byoMeetingUrl: "",
  meetAccessType: "OPEN",
  meetOpenStyle: "docked",
  autoCaptions: true,
  captionLang: "en-IN", // world-ok: DocTalk default caption locale
  translatedCaptionsLang: "off",
  meetAutoRecording: true,
  meetAutoTranscription: true,
  meetSmartNotes: false,
  autoStartVoiceAws: true,
  autoOpenWhatsAppInvite: false,
  startWithCameraOn: true,
  startWithMicOn: true,
  defaultDurationMins: 15,
  defaultDictationLang: "en-IN", // world-ok: DocTalk default dictation locale
};

export interface ClinicProfile {
  name: string;
  code: string;
  doctor: string;
  server: string;
  country: CountryCode;
  specialty: SpecialtySystem;
  consultFee: number;
  taxRate: number;
  invoicePrefix: string;
  payModes: string;
  upiId: string;
  opdMorning: string;
  opdEvening: string;
  slotMinutes: number;
  maxWalkins: number;
  liveConnectedServer: string;
  qualification?: string;
  regNumber?: string;
  phone?: string;
  address?: string;
  locality?: string;
  city?: string;
  postalCode?: string;
  lat?: number;
  lng?: number;
  languages?: string;
  bio?: string;
  googleReviewUrl?: string;
  signatureDataUrl?: string;
  publicEnabled?: boolean;
  telehealth?: TelehealthSettings;
}

export interface ConsultRecording {
  id: string;
  createdAt: string;
  durationSec: number;
  source: "meet_and_mic" | "mic_only" | "google_meet_cloud";
  audioUrl?: string;
  transcript?: string;
}

export interface VisitItem {
  id: string;
  token: string;
  patient: string;
  ageSex: string;
  phone: string;
  complaint: string;
  allergies: string[];
  meetUrl: string;
  consultationId?: string;
  rtcRoomId?: string;
  status: "Waiting" | "In Consult" | "Completed";
  transcript: string;
  recordings?: ConsultRecording[];
}

export interface CaseSheetRecord {
  id: string;
  visitId: string;
  date: string;
  patient: string;
  allergies: string[];
  vitals: string;
  specialtyNote: string;
  assessment: string;
  plan: string;
  meds: string[];
  labs: string[];
}

export interface PharmacyOrder {
  id: string;
  patient: string;
  allergies: string[];
  meds: string[];
  total: number;
  status: "Pending" | "Dispensed";
}

export interface LabOrder {
  id: string;
  patient: string;
  tests: string[];
  resultNote: string;
  status: "Ordered" | "Collected" | "Reported";
}

export interface BedSlot {
  id: string;
  label: string;
  status: "Available" | "Occupied" | "Cleaning";
  patient: string;
  diagnosis: string;
  allergies: string[];
  admittedAt: string;
  notes: string[];
}

export interface CallbackLead {
  id: string;
  name: string;
  phone: string;
  type: "Callback" | "Follow-Up" | "Marketing";
  reason: string;
  due: string;
  status: "Pending" | "Called" | "Booked";
}

export interface BillEntry {
  id: string;
  date: string;
  patient: string;
  items: string;
  amount: number;
  mode: "UPI" | "Cash" | "Card" | "Pending";
}

export interface FeatureWish {
  id: string;
  title: string;
  area: string;
  detail: string;
  votes: number;
}

export interface MicroOffering {
  id: string;
  kind: "service" | "course" | "product";
  title: string;
  description: string;
  price: number;
  tag: string;
}

export interface ClinicDataSlice {
  clinic: ClinicProfile;
  visits: VisitItem[];
  caseSheets: CaseSheetRecord[];
  pharmacy: PharmacyOrder[];
  labs: LabOrder[];
  beds: BedSlot[];
  callbacks: CallbackLead[];
  catalogMeds: CatalogMed[];
  catalogLabs: CatalogLab[];
  bills: BillEntry[];
  featureRequests: FeatureWish[];
  offerings: MicroOffering[];
}

export interface ClinicState extends ClinicDataSlice {
  updateClinic: (patch: Partial<ClinicProfile>) => void;
  applySpecialtyPack: (system: SpecialtySystem) => void;
  addVisit: (v: Omit<VisitItem, "id" | "token" | "meetUrl" | "status" | "transcript">) => VisitItem;
  setVisitStatus: (visitId: string, status: VisitItem["status"]) => void;
  setVisitMeetUrl: (visitId: string, meetUrl: string, consultationId?: string) => void;
  addVisitRecording: (
    visitId: string,
    recording: Omit<ConsultRecording, "id" | "createdAt">,
  ) => void;
  updateVisitRecordingTranscript: (
    visitId: string,
    recordingId: string,
    transcript: string,
  ) => void;
  addAllergyToVisit: (visitId: string, allergy: string) => void;
  removeAllergyFromVisit: (visitId: string, allergy: string) => void;
  signCaseSheet: (
    entry: Omit<CaseSheetRecord, "id" | "date">,
    options?: { followUpLabel?: string; autoBill?: boolean },
  ) => CaseSheetRecord;
  dispensePharmacy: (id: string) => void;
  advanceLabOrder: (id: string, resultNote?: string) => void;
  admitBed: (
    bedId: string,
    patient: string,
    diagnosis: string,
    allergies: string[],
    note: string,
  ) => void;
  addBedNote: (bedId: string, note: string) => void;
  dischargeBed: (bedId: string) => void;
  markBedAvailable: (bedId: string) => void;
  addCallback: (lead: Omit<CallbackLead, "id" | "status">) => void;
  markCallbackCalled: (id: string) => void;
  promoteCallbackToVisit: (id: string) => void;
  addCatalogMed: (med: CatalogMed) => void;
  removeCatalogMed: (name: string) => void;
  addCatalogLab: (lab: CatalogLab) => void;
  removeCatalogLab: (name: string) => void;
  addBill: (bill: Omit<BillEntry, "id" | "date">) => void;
  markBillPaid: (id: string, mode: "UPI" | "Cash" | "Card") => void;
  addFeatureRequest: (wish: Omit<FeatureWish, "id" | "votes">) => void;
  upvoteFeature: (id: string) => void;
  addOffering: (item: Omit<MicroOffering, "id">) => void;
  removeOffering: (id: string) => void;
  restoreBackup: (rawJson: string) => boolean;
  clearDemoData: () => void;
  clearClinicalRecords: () => void;
  signOutClinic: () => void;
}
