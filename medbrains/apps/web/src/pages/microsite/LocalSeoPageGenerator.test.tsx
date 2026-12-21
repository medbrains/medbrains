import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MicrositeSettingsPage } from "../microsite-settings";
import {
  buildLocalSeoDraft,
  findEthicalAdViolations,
  LocalSeoPageGenerator,
  slugifySegment,
} from "./LocalSeoPageGenerator";

vi.mock("@/hooks/useRequirePermission", () => ({ useRequirePermission: vi.fn() }));
vi.mock("@medbrains/stores", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@medbrains/stores")>();
  return { ...actual, useHasPermission: () => true };
});
vi.mock("@/services/microsite.service", () => ({
  micrositeService: {
    listSeoSettings: vi.fn().mockResolvedValue([]),
    listSiteDomains: vi.fn().mockResolvedValue([]),
    getMicrositeConfig: vi.fn().mockResolvedValue({
      whatsapp_enabled: false,
      chat_widget_enabled: false,
    }),
  },
}));

describe("LocalSeoPageGenerator (2027 Service x Locality SEO)", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("slugifies locality segments, caps titles at 60 chars, and flags promotional superlatives", () => {
    expect(slugifySegment("  West Side, Sector 4! ")).toBe("west-side-sector-4");
    expect(slugifySegment("!!!")).toBe("");

    const shortDraft = buildLocalSeoDraft({
      specialty: "cardiology-ecg-echo",
      locality: "Midtown",
      clinicName: "Mercy Clinic",
    });
    expect(shortDraft.slug).toBe("cardiology-ecg-echo-midtown");
    expect(shortDraft.title.length).toBeLessThanOrEqual(60);
    expect(shortDraft.description.length).toBeLessThanOrEqual(158);

    const longDraft = buildLocalSeoDraft({
      specialty: "unknown-key",
      locality: " ",
      clinicName: "Very Long Regional Tertiary Care Teaching Hospital And Research Institute",
    });
    expect(longDraft.slug).toBe("unknown-key-central-district");
    expect(longDraft.title.length).toBeLessThanOrEqual(60);

    expect(findEthicalAdViolations("Factual OPD timings and specialist care")).toEqual([]);
    expect(
      findEthicalAdViolations("Best #1 hospital with guaranteed cure and 100% cure miracle"),
    ).toEqual(["best", "#1 / number one", "guaranteed cure", "100% cure", "miracle"]);
  });

  it("blocks superlatives in branch name and fills the SEO form callback with factual metadata", () => {
    const onApplyDraft = vi.fn();
    render(
      <MantineProvider>
        <LocalSeoPageGenerator onApplyDraft={onApplyDraft} />
      </MantineProvider>,
    );

    expect(screen.getByText("Factual · Ethics Checked")).toBeTruthy();

    fireEvent.click(screen.getByRole("combobox", { name: "Service / Condition" }));
    fireEvent.click(screen.getByText("Pediatrics & Vaccination"));
    fireEvent.change(screen.getByRole("textbox", { name: "City / Locality" }), {
      target: { value: "Northside" },
    });
    const clinicInput = screen.getByRole("textbox", { name: "Hospital / Branch Name" });
    fireEvent.change(clinicInput, { target: { value: "Best #1 Clinic" } });
    expect(screen.getByText("Remove superlatives")).toBeTruthy();
    expect(screen.getByText(/Remove promotional claims/i)).toBeTruthy();

    fireEvent.change(clinicInput, { target: { value: "Sunrise Clinic" } });
    fireEvent.click(screen.getByRole("button", { name: "Fill SEO Form" }));
    expect(onApplyDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        slug: "pediatrics-vaccination-northside",
        title: expect.stringContaining("Pediatrics & Vaccination in Northside"),
      }),
    );
  });

  it("populates MicrositeSettingsPage SEO inputs when Fill SEO Form is clicked", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <MemoryRouter>
        <QueryClientProvider client={qc}>
          <MantineProvider>
            <MicrositeSettingsPage />
          </MantineProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Fill SEO Form" }));
    expect(screen.getByDisplayValue("orthopedics-knee-pain-downtown")).toBeTruthy();
  });
});
