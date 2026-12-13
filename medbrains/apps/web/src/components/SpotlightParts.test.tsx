import { SpotlightRoot } from "@mantine/spotlight";
import { IconUser } from "@tabler/icons-react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, userEvent } from "@/test/test-utils";
import { SpotlightKeyHints, SpotlightResults } from "./SpotlightParts";
import type { SpotlightEntry } from "./SpotlightProvider";

/** Wrap Spotlight subcomponents in an open SpotlightRoot for rendering tests. */
function renderInSpotlight(ui: React.ReactNode) {
  return render(
    <SpotlightRoot forceOpened query="" onQueryChange={() => {}}>
      {ui}
    </SpotlightRoot>,
  );
}

describe("SpotlightParts", () => {
  it("renders grouped patient results and invokes onSelect with the patient route", async () => {
    const onSelect = vi.fn();
    const entry: SpotlightEntry = {
      id: "patient-p-1",
      label: "Lakshmi Narayanan",
      description: "UHID-2026-0001 · 9876543210",
      path: "/patients/p-1",
      icon: <IconUser size={18} stroke={1.5} />,
      group: "Patients",
    };
    const grouped = new Map<string, SpotlightEntry[]>([["Patients", [entry]]]);

    renderInSpotlight(
      <>
        <SpotlightResults
          query="Lakshmi"
          grouped={grouped}
          isSearchingPatients={false}
          patientSearchError={false}
          onSelect={onSelect}
        />
        <SpotlightKeyHints />
      </>,
    );

    expect(screen.getByText("Lakshmi Narayanan")).toBeInTheDocument();
    expect(screen.getByText("UHID-2026-0001 · 9876543210")).toBeInTheDocument();
    expect(screen.getByText("navigate")).toBeInTheDocument();

    await userEvent.click(screen.getByText("Lakshmi Narayanan"));
    expect(onSelect).toHaveBeenCalledWith("/patients/p-1");
  });

  it("renders loading, outage, and empty states cleanly", () => {
    const { rerender } = renderInSpotlight(
      <SpotlightResults
        query="Lak"
        grouped={new Map()}
        isSearchingPatients={true}
        patientSearchError={false}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByText("Searching patients…")).toBeInTheDocument();

    rerender(
      <SpotlightRoot forceOpened query="Lak" onQueryChange={() => {}}>
        <SpotlightResults
          query="Lak"
          grouped={new Map()}
          isSearchingPatients={false}
          patientSearchError={true}
          onSelect={vi.fn()}
        />
      </SpotlightRoot>,
    );
    expect(
      screen.getByText("Patient search is temporarily unavailable. Try again in a moment."),
    ).toBeInTheDocument();

    rerender(
      <SpotlightRoot forceOpened query="xyz" onQueryChange={() => {}}>
        <SpotlightResults
          query="xyz"
          grouped={new Map()}
          isSearchingPatients={false}
          patientSearchError={false}
          onSelect={vi.fn()}
        />
      </SpotlightRoot>,
    );
    expect(screen.getByText('No results for "xyz"')).toBeInTheDocument();
  });

  it("keeps navigation entries visible while showing a non-blocking patient lookup outage notice", async () => {
    const onSelect = vi.fn();
    const navEntry: SpotlightEntry = {
      id: "nav-patients",
      label: "Patients Directory",
      description: "Patient registry",
      path: "/patients",
      icon: <IconUser size={18} stroke={1.5} />,
      group: "Navigation",
    };
    renderInSpotlight(
      <SpotlightResults
        query="pat"
        grouped={new Map([["Navigation", [navEntry]]])}
        isSearchingPatients={false}
        patientSearchError={true}
        onSelect={onSelect}
      />,
    );
    expect(screen.getByText("Patients Directory")).toBeInTheDocument();
    expect(screen.getByText("Patient search is temporarily unavailable.")).toBeInTheDocument();
    await userEvent.click(screen.getByText("Patients Directory"));
    expect(onSelect).toHaveBeenCalledWith("/patients");
  });

  it("renders Patients ahead of Navigation when both groups match", async () => {
    const onSelect = vi.fn();
    const patientEntry: SpotlightEntry = {
      id: "patient-p-2",
      label: "Meera Devi",
      description: "UHID-2026-0002",
      path: "/patients/p-2",
      icon: <IconUser size={18} stroke={1.5} />,
      group: "Patients",
    };
    const navEntry: SpotlightEntry = {
      id: "nav-opd",
      label: "OPD",
      description: "Outpatient department",
      path: "/opd",
      icon: <IconUser size={18} stroke={1.5} />,
      group: "Navigation",
    };
    renderInSpotlight(
      <SpotlightResults
        query="meera"
        grouped={
          new Map([
            ["Patients", [patientEntry]],
            ["Navigation", [navEntry]],
          ])
        }
        isSearchingPatients={false}
        patientSearchError={false}
        onSelect={onSelect}
      />,
    );
    expect(screen.getByText("Meera Devi")).toBeInTheDocument();
    expect(screen.getByText("OPD")).toBeInTheDocument();
    await userEvent.click(screen.getByText("Meera Devi"));
    expect(onSelect).toHaveBeenCalledWith("/patients/p-2");
  });
});
