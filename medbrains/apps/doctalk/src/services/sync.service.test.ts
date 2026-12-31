import { afterEach, describe, expect, it, vi } from "vitest";
import { setCsrfToken } from "./auth.service";
import {
  mergeClinicSnapshots,
  pullClinicSnapshot,
  pushClinicSnapshot,
  submitMedBrainsVoiceDictation,
} from "./sync.service";

describe("sync.service", () => {
  afterEach(() => {
    setCsrfToken("");
    vi.restoreAllMocks();
  });

  it("pushes and pulls tenant-isolated workspace snapshots with CSRF header", async () => {
    setCsrfToken("csrf-abc");
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ key: "workspace" }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([{ key: "workspace", value: { updatedAt: "2026-12-26T00:00:00Z" } }]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    await pushClinicSnapshot("https://api.docta.lk", {
      updatedAt: "2026-12-26T00:00:00Z",
    } as never);
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://api.docta.lk/api/setup/settings",
      expect.objectContaining({
        method: "PUT",
        headers: expect.objectContaining({ "X-CSRF-Token": "csrf-abc" }),
      }),
    );

    const pulled = await pullClinicSnapshot("https://api.docta.lk");
    expect(pulled?.updatedAt).toBe("2026-12-26T00:00:00Z");
  });

  it("merges concurrent device snapshots without dropping remote-only records", async () => {
    const base = {
      clinic: { name: "Clinic A" } as never,
      caseSheets: [],
      pharmacy: [],
      labs: [],
      beds: [],
      callbacks: [],
      catalogMeds: [],
      catalogLabs: [],
      bills: [],
    };
    const merged = mergeClinicSnapshots(
      {
        ...base,
        updatedAt: "2026-12-31T10:05:00Z",
        visits: [{ id: "v-local", patient: "Asha" } as never],
      },
      {
        ...base,
        updatedAt: "2026-12-31T10:00:00Z",
        visits: [{ id: "v-remote", patient: "Rohan" } as never],
      },
    );
    expect(merged.visits.map((v) => v.id)).toEqual(["v-remote", "v-local"]);

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              key: "workspace",
              value: {
                ...base,
                updatedAt: "2026-12-31T10:00:00Z",
                visits: [{ id: "v-remote", patient: "Rohan" }],
              },
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ key: "workspace" }), { status: 200 }));

    const pushed = await pushClinicSnapshot(
      "https://api.docta.lk",
      {
        ...base,
        updatedAt: "2026-12-31T10:05:00Z",
        visits: [{ id: "v-local", patient: "Asha" } as never],
      },
      { mergeRemote: true },
    );
    expect(pushed.visits).toHaveLength(2);
  });

  it("uploads recorded audio to MedBrains AWS Transcribe dictation endpoint and maps draft", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: "d-1",
          encounter_id: "enc-1",
          status: "drafted",
          stt_adapter: "aws_transcribe",
          transcript: "Patient has fever for 3 days.",
          draft: {
            assessment: "Viral fever [R50.9]",
            plan: "Hydration and review in 3 days",
            medications: [{ name: "Paracetamol", dose: "650mg", frequency: "SOS" }],
            investigations: [{ name: "CBC" }],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const out = await submitMedBrainsVoiceDictation(
      "https://api.docta.lk",
      {
        id: "v1",
        token: "#101",
        patient: "Arjun K.",
        ageSex: "34M",
        phone: "9876543210",
        complaint: "Fever",
        allergies: [],
        meetUrl: "",
        status: "In Consult",
        transcript: "",
      },
      new Blob(["fake-audio"], { type: "audio/webm" }),
      4000,
      "ta-IN,en-IN",
      "enc-1",
    );

    expect(out.transcript).toBe("Patient has fever for 3 days.");
    expect(out.assessment).toBe("Viral fever [R50.9]");
    expect(out.meds).toEqual(["Paracetamol 650mg SOS"]);
    expect(out.labs).toEqual(["CBC"]);
    expect(out.sttAdapter).toBe("aws_transcribe");
  });
});
