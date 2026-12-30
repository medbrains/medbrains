import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, userEvent } from "@/test/test-utils";
import { DocumentActions } from "./DocumentActions";

const { renderDocumentMock, queueDocumentPrintMock, printHtmlDocumentMock } = vi.hoisted(() => ({
  renderDocumentMock: vi.fn(),
  queueDocumentPrintMock: vi.fn(),
  printHtmlDocumentMock: vi.fn(),
}));
vi.mock("@medbrains/api/modules/documents", () => ({
  documentsApi: { renderDocument: renderDocumentMock, queueDocumentPrint: queueDocumentPrintMock },
}));
vi.mock("@/lib/print/print-transport", () => ({ printHtmlDocument: printHtmlDocumentMock }));

describe("DocumentActions", () => {
  beforeEach(() => {
    renderDocumentMock.mockReset();
    queueDocumentPrintMock.mockReset();
    printHtmlDocumentMock.mockReset();
  });

  it("prints HTML natively for open & queue actions when Gotenberg is absent", async () => {
    renderDocumentMock.mockResolvedValue({
      mode: "html_fallback",
      document_output_id: null,
      file_key: null,
      download_url: null,
      html: "<html>Invoice</html>",
    });
    render(<DocumentActions templateCode="invoice_gst" sourceId="inv-1" />);
    await userEvent.click(screen.getByRole("button", { name: "PDF" }));
    await userEvent.click(await screen.findByText("Generate & open PDF"));
    await userEvent.click(screen.getByRole("button", { name: "PDF" }));
    await userEvent.click(await screen.findByText("Send to print queue"));
    expect(renderDocumentMock).toHaveBeenCalledWith({
      template_code: "invoice_gst",
      source_id: "inv-1",
      allow_html_fallback: true,
    });
    expect(printHtmlDocumentMock).toHaveBeenCalledTimes(2);
    expect(queueDocumentPrintMock).not.toHaveBeenCalled();
  });

  it("opens stored PDF and queues server print when a PDF output id is returned", async () => {
    const openSpy = vi.spyOn(window, "open").mockReturnValue(null);
    renderDocumentMock.mockResolvedValue({
      mode: "pdf",
      document_output_id: "doc-42",
      file_key: "t/doc-42.pdf",
      download_url: "/api/documents/doc-42/download",
    });
    queueDocumentPrintMock.mockResolvedValue({ printer_name: "Reception-Laser" });
    render(<DocumentActions templateCode="invoice_gst" sourceId="inv-2" />);
    await userEvent.click(screen.getByRole("button", { name: "PDF" }));
    await userEvent.click(await screen.findByText("Generate & open PDF"));
    await userEvent.click(screen.getByRole("button", { name: "PDF" }));
    await userEvent.click(await screen.findByText("Send to print queue"));
    expect(openSpy).toHaveBeenCalledWith("/api/documents/doc-42/download", "_blank");
    expect(queueDocumentPrintMock).toHaveBeenCalledWith("doc-42", { copies: 1 });
    openSpy.mockRestore();
  });
});
