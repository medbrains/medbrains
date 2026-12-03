import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/test-utils";

/** A stand-in tab that names itself, so a test sees which content a value mounts. */
const stub = (name: string) => () => <p>{name}</p>;
vi.mock("./consultation", () => ({ ConsultationTab: stub("consultation") }));
vi.mock("./diagnoses", () => ({ DiagnosesTab: stub("diagnoses") }));
vi.mock("./documentation-tabs", () => ({
  HistoryTab: stub("history"),
  PhysicalExamTab: stub("physical-exam"),
  ROSTab: stub("ros"),
}));
vi.mock("./follow-up", () => ({ FollowUpTab: stub("followup") }));
vi.mock("./investigations", () => ({ InvestigationsTab: stub("investigations") }));
vi.mock("./lazy-parts", () => ({ ChartsTab: stub("charts"), VitalsTab: stub("vitals") }));
vi.mock("./prescriptions-workspace", () => ({ PrescriptionsWorkspace: stub("prescriptions") }));
vi.mock("./specialty-tab", () => ({ SpecialtyTab: stub("specialty") }));
vi.mock("./tabs/certificates-tab", () => ({ CertificatesTab: stub("certificates") }));
vi.mock("./workflow-tabs", () => ({
  ConsentsTab: stub("consents"),
  DocketTab: stub("docket"),
  FeedbackTab: stub("feedback"),
  PreAuthTab: stub("pre-auth"),
  ProceduresTab: stub("procedures"),
  ReferralsTab: stub("referrals"),
  RemindersTab: stub("reminders"),
  TimelineTab: stub("timeline"),
}));
vi.mock("@medbrains/stores", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@medbrains/stores")>()),
  useHasAnyPermission: () => true,
  useHasPermission: () => true,
}));

const { isVisitTabAllowed, TAB_PERMISSIONS, VisitTabPanel } = await import("./visit-tab-panels");
const { OPD_ENCOUNTER_TAB_VALUES } = await import("../opd-workspace");

const context = {
  encounterId: "e1",
  patientId: "p1",
  patientName: "Ravi",
  uhid: "UH-1",
  doctorId: null,
  departmentId: "d1",
  canUpdate: true,
  allergies: [],
};

describe("VisitTabPanel", () => {
  it.each(OPD_ENCOUNTER_TAB_VALUES)("mounts the content of %s", (value) => {
    render(<VisitTabPanel value={value} context={context} />);
    expect(screen.getByText(value)).toBeInTheDocument();
  });

  it("renders nothing for a value no tab has", () => {
    render(<VisitTabPanel value="nope" context={context} />);
    for (const value of OPD_ENCOUNTER_TAB_VALUES) {
      expect(screen.queryByText(value)).not.toBeInTheDocument();
    }
  });
});

describe("isVisitTabAllowed", () => {
  it("asks for the codes the tab's endpoints accept, any one of them", () => {
    const asked: (readonly string[])[] = [];
    const allowed = isVisitTabAllowed("investigations", (codes) => {
      asked.push(codes);
      return false;
    });
    expect(allowed).toBe(false);
    expect(asked).toEqual([TAB_PERMISSIONS.investigations]);
  });

  it("leaves a tab with no established code ungated rather than guessed", () => {
    expect(isVisitTabAllowed("prescriptions", () => false)).toBe(true);
  });
});
