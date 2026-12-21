import { MantineProvider } from "@mantine/core";
import type { AdmissionAttender, WristbandPrintData } from "@medbrains/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AttenderPassModal, buildAttenderPassHtml, maskIdProof } from "./AttenderPassModal";
import { AttenderRowActions } from "./attenders";

const mockGetWristband = vi.fn<() => Promise<WristbandPrintData>>();

vi.mock("@/services/ipd.service", () => ({
  ipdService: { getWristbandPrintData: () => mockGetWristband() },
}));

const ATTENDER = {
  id: "att-1",
  name: "Kavitha Kumar",
  relationship: "Spouse",
  phone: "9876543210",
  id_proof_type: "Aadhaar",
  id_proof_number: "123456789012",
  is_primary: true,
} as AdmissionAttender;

const BAND = {
  patient_name: "Ramesh <Kumar>",
  uhid: "MB-00412",
  admission_number: "IP-2026-00412",
  ward_name: "Cardiac ICU",
  bed_number: "CCU-01",
  gender: "M",
  qr_svg: "<svg>qr</svg>",
  barcode_svg: "<svg>bar</svg>",
} as WristbandPrintData;

/** Renders AttenderPassModal inside Mantine and a fresh QueryClient. */
function wrap(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MantineProvider>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </MantineProvider>,
  );
}

describe("AttenderPassModal & CR80 printable badge", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("masks ID proof numbers and builds escaped CR80 HTML for each access tier", () => {
    expect(maskIdProof("123456789012")).toBe("XXXXXXXX9012");
    expect(maskIdProof("9012")).toBe("9012");
    expect(maskIdProof(null)).toBe("—");

    const html = buildAttenderPassHtml(ATTENDER, BAND, "icu_restricted");
    expect(html).toContain("ICU ATTENDER PASS");
    expect(html).toContain("Ramesh &lt;Kumar&gt;");
    expect(html).toContain("Cardiac ICU · CCU-01");
    expect(html).toContain("Aadhaar · XXXXXXXX9012");
  });

  it("previews attender pass, switches tiers, and prints CR80 badge with popup guard", async () => {
    const [write, close, onClose] = [vi.fn(), vi.fn(), vi.fn()];
    const openSpy = vi
      .spyOn(window, "open")
      .mockReturnValueOnce(null)
      .mockReturnValue({ document: { write, close } } as unknown as Window);
    mockGetWristband.mockResolvedValue(BAND);

    wrap(<AttenderPassModal admissionId="adm-1" attender={ATTENDER} onClose={onClose} />);
    expect(await screen.findByText("IP-2026-00412")).toBeTruthy();
    expect(screen.getByText(/Ramesh <Kumar>/)).toBeTruthy();

    fireEvent.click(screen.getByText("ICU Restricted"));
    expect(screen.getByText("ICU ATTENDER PASS · 1 AT A TIME")).toBeTruthy();

    fireEvent.click(screen.getByText("Print Attender Pass (CR80)"));
    expect(openSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText("Print Attender Pass (CR80)"));
    await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    expect(write.mock.calls[0]?.[0]).toContain("ICU ATTENDER PASS");
    openSpy.mockRestore();
  });

  it("shows honest error state when admission print data fails to load", async () => {
    mockGetWristband.mockRejectedValue(new Error("offline"));
    wrap(<AttenderPassModal admissionId="adm-1" attender={ATTENDER} onClose={vi.fn()} />);
    expect(await screen.findByText("Could not load admission pass details")).toBeTruthy();
  });

  it("wires AttenderRowActions Pass and Delete controls and returns null when closed", () => {
    const [onOpenPass, onDelete] = [vi.fn(), vi.fn()];
    const { container } = wrap(
      <>
        <AttenderPassModal admissionId="adm-1" attender={null} onClose={vi.fn()} />
        <AttenderRowActions
          attender={ATTENDER}
          canManage
          onOpenPass={onOpenPass}
          onDelete={onDelete}
        />
      </>,
    );
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Pass" }));
    expect(onOpenPass).toHaveBeenCalledWith(ATTENDER);
    fireEvent.click(screen.getByRole("button", { name: "Delete attender" }));
  });
});
