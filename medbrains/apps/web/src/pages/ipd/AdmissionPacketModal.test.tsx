import { MantineProvider } from "@mantine/core";
import type { AdmissionRow, WristbandPrintData } from "@medbrains/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdmissionPacketModal, buildAdmissionStickerSheetHtml } from "./AdmissionPacketModal";
import { AdmissionRowActions } from "./admissions";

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

describe("AdmissionPacketModal & row actions", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("builds 6-up stickers, wires row actions, and handles modal flows", async () => {
    const band = {
      patient_name: "Ananya <Test>",
      uhid: "MB-42",
      admission_number: "IP-9",
      gender: "F",
      qr_svg: "<svg/>",
      barcode_svg: "<svg/>",
    } as WristbandPrintData;
    expect(buildAdmissionStickerSheetHtml(band)).toContain("Ananya &lt;Test&gt;");
    const [onChart, onPacket, write, close, onClose] = [
      vi.fn(),
      vi.fn(),
      vi.fn(),
      vi.fn(),
      vi.fn(),
    ];
    const row = {
      id: "adm-9",
      admission_number: "IP-9",
      patient_id: "pat-9",
      patient_name: "Ramesh",
      uhid: "MB-9",
      ward_name: "ICU",
      admitted_at: "2026-12-21T00:00:00Z",
    } as AdmissionRow;
    const openSpy = vi
      .spyOn(window, "open")
      .mockReturnValueOnce(null)
      .mockReturnValue({ document: { write, close } } as unknown as Window);
    mockGetWristband.mockResolvedValue(band);
    render(
      <MantineProvider>
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <AdmissionRowActions row={row} onOpenChart={onChart} onOpenPacket={onPacket} />
            <AdmissionPacketModal target={null} onClose={onClose} />
            <AdmissionPacketModal
              target={{
                admissionId: "adm-9",
                admissionNumber: "IP-9",
                patientId: "pat-9",
                patientName: "Ramesh",
                uhid: "MB-9",
                wardName: "ICU",
              }}
              onClose={onClose}
            />
          </MemoryRouter>
        </QueryClientProvider>
      </MantineProvider>,
    );
    fireEvent.click(screen.getByLabelText("Open admission adm-9"));
    fireEvent.click(screen.getByLabelText("Admission packet for IP-9"));
    expect(onChart).toHaveBeenCalledWith("adm-9");
    expect(onPacket).toHaveBeenCalledWith(expect.objectContaining({ admissionId: "adm-9" }));
    fireEvent.click(screen.getByText("6-Up File & Tube Labels"));
    await waitFor(() => expect(openSpy).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByText("6-Up File & Tube Labels"));
    await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByText("Open Chart"));
    fireEvent.click(screen.getByText("Advance Deposit"));
    expect(mockNavigate).toHaveBeenCalledWith(
      "/billing?tab=invoices&patient_id=pat-9&source=ipd_admission",
    );
    openSpy.mockRestore();
  });
});
