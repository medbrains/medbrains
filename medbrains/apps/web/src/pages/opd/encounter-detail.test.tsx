import { describe, expect, it, vi } from "vitest";
import { Button } from "@/components/ui";
import { render, screen, userEvent } from "@/test/test-utils";

const empty = () => Promise.resolve([]);
vi.mock("@/services/opd.service", () => ({
  opdService: new Proxy({}, { get: () => empty }),
}));
vi.mock("@/services/mrd.service", () => ({ mrdService: new Proxy({}, { get: () => empty }) }));
vi.mock("@medbrains/stores", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@medbrains/stores")>()),
  useHasPermission: () => true,
  useHasAnyPermission: () => true,
}));
vi.mock("@/hooks/usePatientContext", () => ({ usePatientContext: () => ({ data: undefined }) }));
// Each part is tested on its own; here only where it sits matters.
vi.mock("@/components/Patient/PatientContextBanner", () => ({ PatientContextBanner: () => null }));
vi.mock("./visit-summary-strip", () => ({ VisitSummaryStrip: () => <p>summary strip</p> }));
vi.mock("./visit-workspace", () => ({ VisitWorkspace: () => <p>visit tabs</p> }));
vi.mock("@/components/OrderBasket/OrderBasketWorkspace", () => ({
  OrderBasketWorkspace: () => null,
}));
vi.mock("@/components/Patient/PatientFlowNavigator", () => ({
  PatientFlowNavigator: () => <p>journey stages</p>,
}));

const { EncounterDetail } = await import("./encounter-detail");

/** The visit as a doctor opens it, Finish visit handed in by the page. */
function renderVisit() {
  render(
    <EncounterDetail
      encounterId="e1"
      patientId="p1"
      patientName="Ravi Kumar S"
      uhid="UH-0001"
      doctorId={null}
      departmentId="d1"
      canUpdate
      status="in_progress"
      backLabel="Back to Queue"
      onBack={() => undefined}
      finishAction={<Button tone="primary">Finish visit</Button>}
    />,
  );
}

/** Whether `a` comes before `b` in the page. */
const comesBefore = (a: Node, b: Node) =>
  Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("EncounterDetail", () => {
  it("puts Finish visit in the header, then the summary strip, then the tabs", () => {
    renderVisit();
    const finish = screen.getByRole("button", { name: "Finish visit" });
    const strip = screen.getByText("summary strip");
    const tabs = screen.getByText("visit tabs");
    expect(comesBefore(screen.getByRole("heading", { name: "Ravi Kumar S" }), finish)).toBe(true);
    expect(comesBefore(finish, strip)).toBe(true);
    expect(comesBefore(strip, tabs)).toBe(true);
  });

  it("folds the journey bar into Actions, out of the way until asked for", async () => {
    renderVisit();
    expect(screen.queryByText("journey stages")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Actions" }));
    for (const item of ["Patient record", "Order lab tests", "Order imaging"]) {
      expect(await screen.findByText(item)).toBeInTheDocument();
    }
    await userEvent.click(await screen.findByText("Patient journey"));
    expect(await screen.findByRole("dialog", { name: "Patient journey" })).toBeInTheDocument();
    expect(screen.getByText("journey stages")).toBeInTheDocument();
  });
});
