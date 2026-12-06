import { fireEvent } from "@testing-library/react";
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
const { visibleVisitTabs, visitTabStatuses } = await import("./visit-tabs");

const allowAll = { isTabAllowed: () => true, disabledModules: new Set<string>() };

/** The workspace with its tab held in state, as the encounter holds it in the URL hash. */
function Harness({
  initial = "consultation",
  statuses,
}: {
  initial?: string;
  statuses?: Record<string, string>;
}) {
  const [tab, setTab] = useState(initial);
  const { primary, more } = visibleVisitTabs(allowAll);
  return (
    <VisitWorkspace
      activeTab={tab}
      onTabChange={setTab}
      primary={primary}
      more={more}
      statuses={statuses}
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

describe("visit tab statuses and shortcuts", () => {
  it("says how much the visit holds, and nothing rather than 0", () => {
    expect(visitTabStatuses({ diagnoses: 2, drugs: 1, orders: 0 })).toEqual({
      diagnoses: "2",
      prescriptions: "1 drug",
    });
    expect(visitTabStatuses({ diagnoses: 0, drugs: 3, orders: 2 })).toEqual({
      prescriptions: "3 drugs",
      investigations: "2",
    });
  });

  it("shows a tab's count beside it without changing the tab's name", () => {
    render(<Harness statuses={{ prescriptions: "3 drugs" }} />);
    const tab = screen.getByRole("tab", { name: "Prescriptions" });
    expect(tab).toHaveAccessibleDescription("· 3 drugs");
    expect(tab).toHaveTextContent("Prescriptions · 3 drugs");
  });

  it("opens tabs with Alt+1..5 by the physical key, even while typing in a note", () => {
    render(<Harness />);
    const note = screen.getByRole("textbox", { name: "consultation notes" });
    fireEvent.keyDown(note, { key: "™", code: "Digit2", altKey: true });
    expect(screen.getByRole("tab", { name: "Diagnoses" })).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(document.body, { key: "5", code: "Digit5", altKey: true });
    expect(screen.getByRole("tab", { name: "More" })).toHaveAttribute("aria-selected", "true");
  });
});

describe("More", () => {
  it("lists every section of the old rail in its groups, the open one marked", async () => {
    render(<Harness initial="timeline" />);
    for (const group of ["Workup", "Assessment & orders", "Records", "Admin & other"]) {
      expect(screen.getByRole("tablist", { name: group })).toBeInTheDocument();
    }
    const records = screen.getByRole("tablist", { name: "Records" });
    expect(records).toHaveTextContent("TimelineChartsCertificatesConsentsDocket");
    expect(screen.getByRole("tab", { name: "Timeline" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Lab and imaging orders are on the Orders tab.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Pre-authorisation" }));
    expect(screen.getByRole("textbox", { name: "pre-auth notes" })).toBeVisible();
  });
});
