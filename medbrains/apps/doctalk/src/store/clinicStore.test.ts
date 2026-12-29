import { beforeEach, describe, expect, it } from "vitest";
import { useClinicStore } from "./clinicStore";

describe("useClinicStore", () => {
  beforeEach(() => {
    useClinicStore.setState(useClinicStore.getInitialState(), true);
  });

  it("adds visits, manages allergies, signs case sheets, and dispatches Rx + Labs", () => {
    const store = useClinicStore.getState();
    const visit = store.addVisit({
      patient: "Kiran M.",
      ageSex: "29M",
      phone: "9876540011",
      complaint: "Fever 2d",
      allergies: ["Sulfa"],
    });
    expect(visit.meetUrl).toBe("");
    useClinicStore.getState().setVisitMeetUrl(visit.id, "https://meet.google.com/ehg-uqke-fks");
    expect(useClinicStore.getState().visits.find((v) => v.id === visit.id)?.meetUrl).toBe(
      "https://meet.google.com/ehg-uqke-fks",
    );

    useClinicStore.getState().addAllergyToVisit(visit.id, "Penicillin");
    expect(useClinicStore.getState().visits.find((v) => v.id === visit.id)?.allergies).toEqual([
      "Sulfa",
      "Penicillin",
    ]);

    useClinicStore.getState().removeAllergyFromVisit(visit.id, "Sulfa");
    expect(useClinicStore.getState().visits.find((v) => v.id === visit.id)?.allergies).toEqual([
      "Penicillin",
    ]);

    const prevRx = useClinicStore.getState().pharmacy.length;
    const prevLabs = useClinicStore.getState().labs.length;
    useClinicStore.getState().signCaseSheet({
      visitId: visit.id,
      patient: "Kiran M. (29M)",
      allergies: ["Penicillin"],
      vitals: "Temp 100.1°F",
      specialtyNote: "Clear",
      assessment: "Viral URI [J06.9]",
      plan: "Hydrate",
      meds: ["Tab. Paracetamol 650mg (WHO INN)"],
      labs: ["CBC with Differential"],
    });
    const after = useClinicStore.getState();
    expect(after.pharmacy.length).toBe(prevRx + 1);
    expect(after.labs.length).toBe(prevLabs + 1);
    expect(after.visits.find((v) => v.id === visit.id)?.status).toBe("Completed");
  });

  it("handles pharmacy dispense, lab progression, IPD beds, callbacks, catalog, billing, and packs", () => {
    const s = useClinicStore.getState();
    s.dispensePharmacy("RX-101");
    expect(useClinicStore.getState().pharmacy.find((p) => p.id === "RX-101")?.status).toBe(
      "Dispensed",
    );

    s.advanceLabOrder("LAB-201", "Collected morning");
    expect(useClinicStore.getState().labs.find((l) => l.id === "LAB-201")?.status).toBe(
      "Collected",
    );
    s.advanceLabOrder("LAB-201", "HbA1c 7.1%");
    expect(useClinicStore.getState().labs.find((l) => l.id === "LAB-201")?.status).toBe("Reported");

    s.admitBed("B-02", "Neha T. (30F)", "IV Hydration", [], "BP 110/70");
    s.addBedNote("B-02", "Tolerating oral fluids");
    expect(useClinicStore.getState().beds.find((b) => b.id === "B-02")?.notes.length).toBe(2);
    s.dischargeBed("B-02");
    expect(useClinicStore.getState().beds.find((b) => b.id === "B-02")?.status).toBe("Cleaning");
    s.markBedAvailable("B-02");
    expect(useClinicStore.getState().beds.find((b) => b.id === "B-02")?.status).toBe("Available");

    s.addCallback({
      name: "Divya P.",
      phone: "9876512345",
      type: "Callback",
      reason: "Evening consult",
      due: "Today 5 PM",
    });
    const cbId = useClinicStore.getState().callbacks[0]?.id ?? "";
    s.markCallbackCalled(cbId);
    s.promoteCallbackToVisit(cbId);
    expect(useClinicStore.getState().callbacks.find((c) => c.id === cbId)?.status).toBe("Booked");

    s.applySpecialtyPack("siddha");
    expect(useClinicStore.getState().clinic.specialty).toBe("siddha");
    expect(useClinicStore.getState().catalogMeds[0]?.name).toContain("Nilavembu");

    s.addBill({ patient: "Arjun K.", items: "OPD Consult", amount: 500, mode: "Pending" });
    const billId = useClinicStore.getState().bills[0]?.id ?? "";
    s.markBillPaid(billId, "UPI");
    expect(useClinicStore.getState().bills.find((b) => b.id === billId)?.mode).toBe("UPI");

    s.addFeatureRequest({ title: "SMS Alerts", area: "Billing", detail: "Send receipt SMS" });
    const frId = useClinicStore.getState().featureRequests[0]?.id ?? "";
    s.upvoteFeature(frId);
    expect(useClinicStore.getState().featureRequests.find((f) => f.id === frId)?.votes).toBe(2);

    s.setVisitStatus("v-1", "In Consult");
    expect(useClinicStore.getState().visits.find((v) => v.id === "v-1")?.status).toBe("In Consult");

    const prevBills = useClinicStore.getState().bills.length;
    const prevCallbacks = useClinicStore.getState().callbacks.length;
    s.signCaseSheet(
      {
        visitId: "v-1",
        patient: "Arjun K. (34M)",
        allergies: ["Penicillin"],
        vitals: "100.2F",
        specialtyNote: "",
        assessment: "Viral URI",
        plan: "Rest",
        meds: ["Tab. Paracetamol 650mg (WHO INN)"],
        labs: [],
      },
      { followUpLabel: "7 Days", autoBill: true },
    );
    expect(useClinicStore.getState().bills.length).toBe(prevBills + 1);
    expect(useClinicStore.getState().callbacks.length).toBe(prevCallbacks + 1);

    const backup = JSON.stringify(useClinicStore.getState());
    expect(s.restoreBackup(backup)).toBe(true);
    expect(s.restoreBackup("{invalid")).toBe(false);

    s.updateClinic({ liveConnectedServer: "https://api.docta.lk" });
    s.signOutClinic();
    const afterSignOut = useClinicStore.getState();
    expect(afterSignOut.clinic.liveConnectedServer).toBe("");
    expect(afterSignOut.visits).toHaveLength(0);
    expect(afterSignOut.caseSheets).toHaveLength(0);
    expect(afterSignOut.pharmacy).toHaveLength(0);
    expect(afterSignOut.labs).toHaveLength(0);
    expect(afterSignOut.bills).toHaveLength(0);
    expect(afterSignOut.callbacks).toHaveLength(0);
    expect(afterSignOut.beds.every((b) => b.status === "Available")).toBe(true);
  });
});
