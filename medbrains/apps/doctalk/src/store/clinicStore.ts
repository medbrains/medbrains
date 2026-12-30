/**
 * Zustand persisted store for DocTalk Mini-HIMS clinic operations.
 * Keeps every click instant (0ms UI latency) while bridging to api.docta.lk when connected.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  COUNTRY_PACKS,
  type CountryCode,
  SPECIALTY_PACKS,
  type SpecialtySystem,
} from "../data/packs";
import { createInitialClinicSeed } from "./clinicSeed";
import {
  buildSignedCaseSheetUpdate,
  emptyClinicalSlice,
  resetBedSlot,
  shortClockTime,
} from "./clinicStoreHelpers";
import type { ClinicState, VisitItem } from "./clinicTypes";

/** Persisted Zustand store for DocTalk Mini-HIMS operations. */
export const useClinicStore = create<ClinicState>()(
  persist(
    (set, get) => ({
      ...createInitialClinicSeed(),

      updateClinic: (patch) => set((state) => ({ clinic: { ...state.clinic, ...patch } })),

      applySpecialtyPack: (system) =>
        set((state) => {
          const sp = SPECIALTY_PACKS[system];
          return {
            clinic: { ...state.clinic, specialty: system },
            catalogMeds: sp.meds,
            catalogLabs: sp.labs,
          };
        }),

      addVisit: (v) => {
        const nextNum = get().visits.length + 1;
        const cleanCode = (get().clinic.code || "clinic").toLowerCase().replace(/[^a-z0-9]/g, "");
        const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
        const created: VisitItem = {
          ...v,
          id: `v-${Date.now()}`,
          token: `#${nextNum}`,
          meetUrl: "",
          rtcRoomId: `dt-${cleanCode.slice(0, 12)}-${suffix}`,
          status: "Waiting",
          transcript: "",
        };
        set((state) => ({ visits: [created, ...state.visits] }));
        return created;
      },

      setVisitStatus: (visitId, status) =>
        set((state) => ({
          visits: state.visits.map((v) => (v.id === visitId ? { ...v, status } : v)),
        })),

      setVisitMeetUrl: (visitId, meetUrl, consultationId) =>
        set((state) => ({
          visits: state.visits.map((v) =>
            v.id === visitId
              ? { ...v, meetUrl, consultationId: consultationId ?? v.consultationId }
              : v,
          ),
        })),

      addVisitRecording: (visitId, recording) =>
        set((state) => ({
          visits: state.visits.map((v) =>
            v.id === visitId
              ? {
                  ...v,
                  recordings: [
                    { ...recording, id: `rec-${Date.now()}`, createdAt: shortClockTime() },
                    ...(v.recordings ?? []).slice(0, 9),
                  ],
                }
              : v,
          ),
        })),

      updateVisitRecordingTranscript: (visitId, recordingId, transcript) =>
        set((state) => ({
          visits: state.visits.map((v) =>
            v.id === visitId
              ? {
                  ...v,
                  transcript: transcript || v.transcript,
                  recordings: (v.recordings ?? []).map((r) =>
                    r.id === recordingId ? { ...r, transcript } : r,
                  ),
                }
              : v,
          ),
        })),

      addAllergyToVisit: (visitId, allergy) => {
        const clean = allergy.trim();
        if (!clean) return;
        set((state) => ({
          visits: state.visits.map((v) =>
            v.id === visitId && !v.allergies.includes(clean)
              ? { ...v, allergies: [...v.allergies, clean] }
              : v,
          ),
        }));
      },

      removeAllergyFromVisit: (visitId, allergy) =>
        set((state) => ({
          visits: state.visits.map((v) =>
            v.id === visitId ? { ...v, allergies: v.allergies.filter((a) => a !== allergy) } : v,
          ),
        })),

      signCaseSheet: (entry, options) => {
        const { sheet, patch } = buildSignedCaseSheetUpdate(get(), entry, options);
        set(patch);
        return sheet;
      },

      dispensePharmacy: (id) =>
        set((state) => ({
          pharmacy: state.pharmacy.map((rx) =>
            rx.id === id ? { ...rx, status: "Dispensed" } : rx,
          ),
        })),

      advanceLabOrder: (id, resultNote) =>
        set((state) => ({
          labs: state.labs.map((lab) => {
            if (lab.id !== id) return lab;
            const nextStatus = lab.status === "Ordered" ? "Collected" : "Reported";
            return {
              ...lab,
              status: nextStatus,
              resultNote:
                resultNote ??
                (nextStatus === "Collected" ? "Sample collected" : "Within normal limits"),
            };
          }),
        })),

      admitBed: (bedId, patient, diagnosis, allergies, note) =>
        set((state) => ({
          beds: state.beds.map((b) =>
            b.id === bedId
              ? {
                  ...b,
                  status: "Occupied",
                  patient,
                  diagnosis,
                  allergies,
                  admittedAt: `Today ${shortClockTime()}`,
                  notes: [note],
                }
              : b,
          ),
        })),

      addBedNote: (bedId, note) =>
        set((state) => ({
          beds: state.beds.map((b) => (b.id === bedId ? { ...b, notes: [...b.notes, note] } : b)),
        })),

      dischargeBed: (bedId) =>
        set((state) => ({
          beds: state.beds.map((b) => (b.id === bedId ? resetBedSlot(b, "Cleaning") : b)),
        })),

      markBedAvailable: (bedId) =>
        set((state) => ({
          beds: state.beds.map((b) => (b.id === bedId ? { ...b, status: "Available" } : b)),
        })),

      addCallback: (lead) =>
        set((state) => ({
          callbacks: [{ ...lead, id: `CB-${Date.now()}`, status: "Pending" }, ...state.callbacks],
        })),

      markCallbackCalled: (id) =>
        set((state) => ({
          callbacks: state.callbacks.map((c) => (c.id === id ? { ...c, status: "Called" } : c)),
        })),

      promoteCallbackToVisit: (id) => {
        const lead = get().callbacks.find((c) => c.id === id);
        if (!lead) return;
        get().addVisit({
          patient: lead.name,
          ageSex: "Adult",
          phone: lead.phone,
          complaint: lead.reason,
          allergies: [],
        });
        set((state) => ({
          callbacks: state.callbacks.map((c) => (c.id === id ? { ...c, status: "Booked" } : c)),
        }));
      },

      addCatalogMed: (med) => set((state) => ({ catalogMeds: [...state.catalogMeds, med] })),

      removeCatalogMed: (name) =>
        set((state) => ({ catalogMeds: state.catalogMeds.filter((m) => m.name !== name) })),

      addCatalogLab: (lab) => set((state) => ({ catalogLabs: [...state.catalogLabs, lab] })),

      removeCatalogLab: (name) =>
        set((state) => ({ catalogLabs: state.catalogLabs.filter((l) => l.name !== name) })),

      addBill: (bill) =>
        set((state) => ({
          bills: [
            {
              ...bill,
              id: `${state.clinic.invoicePrefix}${1001 + state.bills.length}`,
              date: `Today ${shortClockTime()}`,
            },
            ...state.bills,
          ],
        })),

      markBillPaid: (id, mode) =>
        set((state) => ({
          bills: state.bills.map((b) => (b.id === id ? { ...b, mode } : b)),
        })),

      addFeatureRequest: (wish) =>
        set((state) => ({
          featureRequests: [
            { ...wish, id: `FR-${Date.now()}`, votes: 1 },
            ...state.featureRequests,
          ],
        })),

      upvoteFeature: (id) =>
        set((state) => ({
          featureRequests: state.featureRequests.map((f) =>
            f.id === id ? { ...f, votes: f.votes + 1 } : f,
          ),
        })),

      addOffering: (item) =>
        set((state) => ({
          offerings: [{ ...item, id: `OF-${Date.now()}` }, ...state.offerings],
        })),

      removeOffering: (id) =>
        set((state) => ({
          offerings: state.offerings.filter((o) => o.id !== id),
        })),

      restoreBackup: (rawJson) => {
        try {
          const parsed = JSON.parse(rawJson) as Partial<ClinicState>;
          if (!parsed || typeof parsed !== "object" || !parsed.clinic) return false;
          set((state) => ({
            clinic: { ...state.clinic, ...parsed.clinic },
            visits: Array.isArray(parsed.visits) ? parsed.visits : state.visits,
            caseSheets: Array.isArray(parsed.caseSheets) ? parsed.caseSheets : state.caseSheets,
            pharmacy: Array.isArray(parsed.pharmacy) ? parsed.pharmacy : state.pharmacy,
            labs: Array.isArray(parsed.labs) ? parsed.labs : state.labs,
            beds: Array.isArray(parsed.beds) ? parsed.beds : state.beds,
            callbacks: Array.isArray(parsed.callbacks) ? parsed.callbacks : state.callbacks,
            catalogMeds: Array.isArray(parsed.catalogMeds) ? parsed.catalogMeds : state.catalogMeds,
            catalogLabs: Array.isArray(parsed.catalogLabs) ? parsed.catalogLabs : state.catalogLabs,
            bills: Array.isArray(parsed.bills) ? parsed.bills : state.bills,
            offerings: Array.isArray(parsed.offerings) ? parsed.offerings : state.offerings,
          }));
          return true;
        } catch {
          return false;
        }
      },

      clearDemoData: () =>
        set((state) => ({
          visits: state.visits.filter((v) => !["v-1", "v-2", "v-3"].includes(v.id)),
          caseSheets: state.caseSheets.filter((c) => c.id !== "cs-1"),
          pharmacy: state.pharmacy.filter((p) => p.id !== "RX-101"),
          labs: state.labs.filter((l) => l.id !== "LAB-201"),
          callbacks: state.callbacks.filter((c) => !["CB-1", "CB-2", "CB-3"].includes(c.id)),
          bills: state.bills.filter(
            (b) => !["DT-INV-1001", "DT-INV-1002", "DT-INV-1003"].includes(b.id),
          ),
          offerings: state.offerings.filter((o) => !["OF-1", "OF-2", "OF-3"].includes(o.id)),
          beds: state.beds.map((b) =>
            b.id === "B-01" && b.patient.startsWith("Lakshmi") ? resetBedSlot(b, "Available") : b,
          ),
        })),

      clearClinicalRecords: () => set((state) => emptyClinicalSlice(state.beds)),

      signOutClinic: () =>
        set((state) => ({
          clinic: { ...state.clinic, liveConnectedServer: "" },
          ...emptyClinicalSlice(state.beds),
        })),
    }),
    {
      name: "doctalk_clinic_v2",
      onRehydrateStorage: () => (state) => {
        if (!state || typeof window === "undefined") return;
        if (state.clinic.liveConnectedServer) {
          state.clearDemoData();
        }
        const qs = new URLSearchParams(window.location.search);
        const clinicName = qs.get("clinic")?.trim();
        if (!clinicName) return;
        const rawCountry = qs.get("country")?.trim().toUpperCase() as CountryCode | undefined;
        const country: CountryCode =
          rawCountry && COUNTRY_PACKS[rawCountry] ? rawCountry : state.clinic.country;
        const rawSystem = qs.get("system")?.trim().toLowerCase() as SpecialtySystem | undefined;
        const system: SpecialtySystem =
          rawSystem && SPECIALTY_PACKS[rawSystem] ? rawSystem : state.clinic.specialty;
        state.updateClinic({
          name: clinicName,
          doctor: qs.get("doctor")?.trim() || state.clinic.doctor,
          code: qs.get("code")?.trim() || state.clinic.code,
          server: qs.get("server")?.trim() || state.clinic.server,
          country,
          liveConnectedServer:
            qs.get("live") === "1"
              ? qs.get("server")?.trim() || state.clinic.server
              : state.clinic.liveConnectedServer,
        });
        if (rawSystem && SPECIALTY_PACKS[rawSystem]) {
          state.applySpecialtyPack(system);
        }
      },
    },
  ),
);
