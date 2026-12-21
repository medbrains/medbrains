import { MantineProvider } from "@mantine/core";
import type { WristbandPrintData } from "@medbrains/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AdmissionPacketModal,
  type AdmissionPacketTarget,
  buildAdmissionStickerSheetHtml,
} from "./AdmissionPacketModal";

const mockNavigate = vi.fn();
const mockGetWristband = vi.fn<() => Promise<WristbandPrintData>>();

vi.mock("react-router", async (orig) => ({
  ...(await orig<typeof import("react-router")>()),
  useNavigate: () => mockNavigate,
}));
vi.mock("@medbrains/stores", async (orig) => ({
  ...(await orig<typeof import("@medbrains/stores")>()),
  useHasPermission: () => true,
}));
vi.mock("@/services/ipd.service", () => ({
  ipdService: { getWristbandPrintData: () => mockGetWristband(), getAdmissionPrintData: vi.fn() },
}));

const TARGET: AdmissionPacketTarget = {
  admissionId: "adm-9",
  admissionNumber: "IP-2026-00412",
  patientId: "pat-9",
  patientName: "Ramesh Kumar",
  uhid: "MB-00412",
  wardName: "Cardiac ICU",
};
const BAND = {
  patient_name: "Ananya <Test>",
  uhid: "MB-00042",
  admission_number: "IP-2026-00412",
  date_of_birth: "1994-05-11",
  gender: "F",
  blood_group: "O+",
  qr_svg: "<svg>qr</svg>",
  barcode_svg: "<svg>bar</svg>",
} as WristbandPrintData;

describe("AdmissionPacketModal & 6-up barcode label sheet", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });
  it("escapes dynamic text and builds 6 barcode + QR stickers", () => {
    const html = buildAdmissionStickerSheetHtml(BAND);
    expect(html).toContain("Ananya &lt;Test&gt;");
    expect(html).toContain("IP: IP-2026-00412");
    expect(html).toContain("CASE FILE");
    expect(html).toContain("LAB SPECIMEN");
  });
  it("renders IP number, wristband, 6-up labels, consents, and chart/deposit links", async () => {
    const [write, close, onClose] = [vi.fn(), vi.fn(), vi.fn()];
    const openSpy = vi
      .spyOn(window, "open")
      .mockReturnValue({ document: { write, close } } as unknown as Window);
    mockGetWristband.mockResolvedValue(BAND);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <MantineProvider>
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <AdmissionPacketModal target={TARGET} onClose={onClose} />
          </MemoryRouter>
        </QueryClientProvider>
      </MantineProvider>,
    );
    expect(screen.getByText("IP-2026-00412")).toBeTruthy();
    expect(screen.getByText("Wristband (QR + Barcode)")).toBeTruthy();
    expect(screen.getByText("General Admission")).toBeTruthy();
    fireEvent.click(screen.getByText("6-Up File & Tube Labels"));
    await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    expect(write.mock.calls[0]?.[0]).toContain("CASE FILE");
    fireEvent.click(screen.getByText("Open Chart"));
    expect(mockNavigate).toHaveBeenCalledWith("/ipd/admissions/adm-9");
    fireEvent.click(screen.getByText("Advance Deposit"));
    expect(mockNavigate).toHaveBeenCalledWith(
      "/billing?tab=invoices&patient_id=pat-9&source=ipd_admission",
    );
    openSpy.mockRestore();
  });
});
