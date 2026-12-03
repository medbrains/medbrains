import { Menu } from "@mantine/core";
import { usePermissionStore } from "@medbrains/stores";
import { describe, expect, it, vi } from "vitest";
import { PrintDocumentIconMenu } from "@/components/Print/PrintDocumentIconMenu";
import { Button } from "@/components/ui";
import { render, screen, userEvent } from "@/test/test-utils";

vi.mock("@/hooks/usePatientContext", () => ({
  usePatientContext: () => ({ data: { age_years: 58, gender: "male" } }),
}));
// The banner's own chips are tested with the banner; here it only has to sit in the bar.
vi.mock("@/components/Patient/PatientContextBanner", () => ({
  PatientContextBanner: ({ omitChips }: { omitChips?: string[] }) => (
    <span>patient signals without {omitChips?.join(", ")}</span>
  ),
}));

const { VisitBar } = await import("./visit-bar");

describe("VisitBar", () => {
  it("names the patient with UHID, age and sex, and carries Finish visit in the header", async () => {
    const onBack = vi.fn();
    render(
      <VisitBar
        patientId="p1"
        patientName="Ravi Kumar S"
        uhid="UH-0001"
        encounterId="e1"
        status="in_progress"
        backLabel="Back to Queue"
        onBack={onBack}
      >
        <Button tone="primary">Finish visit</Button>
      </VisitBar>,
    );
    expect(screen.getByRole("heading", { name: "Ravi Kumar S" })).toBeInTheDocument();
    expect(screen.getByText("UH-0001 · 58y · male")).toBeInTheDocument();
    expect(screen.getByText("in progress")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Finish visit" })).toBeInTheDocument();
    // The strip below names the allergies; the header does not repeat them.
    expect(screen.getByText(/without drug-allergies, allergies, nka/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Back to Queue" }));
    expect(onBack).toHaveBeenCalledOnce();
  });
});

describe("PrintDocumentIconMenu with a label", () => {
  it("is a labelled Print button listing the screen's own item and the reader's documents", async () => {
    usePermissionStore.getState().setPermissions("doctor", ["opd.visit.update", "patients.view"]);
    render(
      <PrintDocumentIconMenu
        idKind="encounter"
        recordId="e1"
        label="Print"
        extraItems={<Menu.Item>Visit summary</Menu.Item>}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Print" }));
    expect(await screen.findByRole("menuitem", { name: "Visit summary" })).toBeInTheDocument();
    expect(await screen.findByText("Prescription")).toBeInTheDocument();
  });

  it("still shows the screen's own item when the reader may print no registry document", async () => {
    usePermissionStore.getState().setPermissions("doctor", []);
    render(
      <PrintDocumentIconMenu
        idKind="encounter"
        recordId="e1"
        label="Print"
        extraItems={<Menu.Item>Visit summary</Menu.Item>}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Print" }));
    expect(await screen.findByRole("menuitem", { name: "Visit summary" })).toBeInTheDocument();
    expect(screen.queryByText("Prescription")).not.toBeInTheDocument();
  });
});
