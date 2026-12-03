import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, userEvent } from "@/test/test-utils";

// Each tab's content is a labelled textbox, so a test can type into it and see
// whether the typing survives a tab switch. "Charts" crashes on render.
vi.mock("./visit-tab-panels", () => ({
  VisitTabPanel: ({ value }: { value: string }) => {
    if (value === "charts") throw new Error("malformed chart data");
    return <textarea aria-label={`${value} notes`} />;
  },
}));

const { VisitWorkspace } = await import("./visit-workspace");
const { visibleVisitTabs } = await import("./visit-tabs");

const allowAll = { isTabAllowed: () => true, disabledModules: new Set<string>() };

/** The workspace with its tab held in state, as the encounter holds it in the URL hash. */
function Harness({ initial = "consultation" }: { initial?: string }) {
  const [tab, setTab] = useState(initial);
  const { primary, more } = visibleVisitTabs(allowAll);
  return (
    <VisitWorkspace
      activeTab={tab}
      onTabChange={setTab}
      primary={primary}
      more={more}
      context={{
        encounterId: "e1",
        patientId: "p1",
        patientName: "Ravi",
        uhid: "UH-1",
        doctorId: null,
        departmentId: "d1",
        canUpdate: true,
        allergies: [],
      }}
    />
  );
}

describe("visibleVisitTabs", () => {
  it("puts the four visit tabs in front, in consultation order, and the rest under More", () => {
    const { primary, more } = visibleVisitTabs(allowAll);
    expect(primary.map((t) => t.label)).toEqual([
      "Consultation",
      "Diagnoses",
      "Prescriptions",
      "Orders",
    ]);
    expect(more.map((t) => t.label)).toContain("Physical exam");
    expect(more.map((t) => t.label)).toContain("Vitals");
  });

  it("hides Orders when the hospital has the lab brick switched off", () => {
    const { primary } = visibleVisitTabs({ ...allowAll, disabledModules: new Set(["lab"]) });
    expect(primary.map((t) => t.value)).not.toContain("investigations");
  });

  it("hides a tab whose permission the user lacks", () => {
    const { primary, more } = visibleVisitTabs({
      ...allowAll,
      isTabAllowed: (value) => value !== "diagnoses" && value !== "timeline",
    });
    expect(primary.map((t) => t.value)).not.toContain("diagnoses");
    expect(more.map((t) => t.value)).not.toContain("timeline");
  });
});

describe("VisitWorkspace", () => {
  it("shows full-word tabs and opens a More section from a link", () => {
    render(<Harness initial="history" />);
    for (const name of ["Consultation", "Diagnoses", "Prescriptions", "Orders", "More"]) {
      expect(screen.getByRole("tab", { name })).toBeInTheDocument();
    }
    expect(screen.getByRole("tab", { name: "More" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "History" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("textbox", { name: "history notes" })).toBeVisible();
  });

  it("keeps what was typed in a tab when the doctor switches away and back", async () => {
    render(<Harness />);
    await userEvent.type(screen.getByRole("textbox", { name: "consultation notes" }), "Fever 3d");
    await userEvent.click(screen.getByRole("tab", { name: "Prescriptions" }));
    expect(screen.getByRole("textbox", { name: "prescriptions notes" })).toBeVisible();
    await userEvent.click(screen.getByRole("tab", { name: "Consultation" }));
    expect(screen.getByRole("textbox", { name: "consultation notes" })).toHaveValue("Fever 3d");
  });

  it("reopens the last More section, and keeps a crashing section inside its own tab", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<Harness />);
    await userEvent.click(screen.getByRole("tab", { name: "More" }));
    expect(screen.getByRole("tab", { name: "Vitals" })).toHaveAttribute("aria-selected", "true");
    await userEvent.click(screen.getByRole("tab", { name: "Charts" }));
    expect(screen.getByText("Charts couldn't load")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Consultation" }));
    expect(screen.getByRole("textbox", { name: "consultation notes" })).toBeVisible();
    await userEvent.click(screen.getByRole("tab", { name: "More" }));
    expect(screen.getByRole("tab", { name: "Charts" })).toHaveAttribute("aria-selected", "true");
  });
});
