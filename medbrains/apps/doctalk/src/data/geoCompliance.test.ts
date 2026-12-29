import { describe, expect, it } from "vitest";
import type { ClinicProfile } from "../store/clinicStore";
import {
  auditNmcCompliance,
  buildDoctorJsonLd,
  buildGoogleBusinessKit,
  buildVernacularHealthCard,
  haversineKm,
} from "./geoCompliance";

const sampleClinic: ClinicProfile = {
  name: "Idhaya Dental Clinic",
  code: "IDHAYADENTAL",
  doctor: "Dr. Meenakshi S.",
  qualification: "BDS, MDS",
  regNumber: "DCI-44210",
  server: "https://api.docta.lk",
  country: "IN",
  specialty: "dental",
  consultFee: 400,
  taxRate: 0,
  invoicePrefix: "INV-",
  payModes: "UPI, Cash",
  upiId: "idhaya@upi",
  opdMorning: "09:30 - 13:30",
  opdEvening: "17:00 - 20:30",
  slotMinutes: 15,
  maxWalkins: 25,
  liveConnectedServer: "https://api.docta.lk",
  locality: "Anna Nagar",
  city: "Chennai",
  postalCode: "600040",
  lat: 13.085,
  lng: 80.21,
  languages: "English, Tamil",
  phone: "9876543210",
};

describe("geoCompliance", () => {
  it("flags banned NMC/DCI promotional superlatives and discounts, and passes factual bios", () => {
    const bad = auditNmcCompliance(
      "Best dentist in Chennai! Guaranteed 100% painless cure, 50% off!",
    );
    expect(bad.length).toBe(3);

    const good = auditNmcCompliance(
      "BDS, MDS offering restorative dentistry, scaling, and root canal consultations in Anna Nagar.",
    );
    expect(good).toHaveLength(0);
  });

  it("computes accurate Haversine distance between nearby Chennai localities", () => {
    const km = haversineKm(13.085, 80.21, 13.0604, 80.2496);
    expect(km).toBeGreaterThan(4.5);
    expect(km).toBeLessThan(6.0);
  });

  it("builds vernacular health cards, GBP copy kit, and valid Schema.org JSON-LD", () => {
    const ta = buildVernacularHealthCard("ta", sampleClinic, "https://docta.lk/dr/idhayadental");
    expect(ta.body).toContain("DCI-44210");
    expect(ta.body).toContain("Anna Nagar");

    const gbp = buildGoogleBusinessKit(
      sampleClinic,
      ["Scaling", "Root Canal"],
      "https://docta.lk/dr/idhayadental",
    );
    expect(gbp.description).toContain("Anna Nagar, Chennai, 600040");
    expect(auditNmcCompliance(gbp.description)).toHaveLength(0);

    const ld = JSON.parse(buildDoctorJsonLd(sampleClinic, "https://docta.lk/dr/idhayadental")) as {
      "@type": string;
      geo: { latitude: number };
    };
    expect(ld["@type"]).toBe("MedicalClinic");
    expect(ld.geo.latitude).toBe(13.085);
  });
});
