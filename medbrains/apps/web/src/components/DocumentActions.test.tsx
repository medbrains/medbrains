import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, userEvent } from "@/test/test-utils";
import { DocumentActions } from "./DocumentActions";

const { renderDocumentMock, queueDocumentPrintMock, printHtmlDocumentMock } = vi.hoisted(() => ({
  renderDocumentMock: vi.fn(),
  queueDocumentPrintMock: vi.fn(),
  printHtmlDocumentMock: vi.fn(),
}));

vi.mock("@medbrains/api/modules/documents", () => ({
  documentsApi: {
    renderDocument: renderDocumentMock,
    queueDocumentPrint: queueDocumentPrintMock,
  },
}));

vi.mock("@/lib/print/print-transport", () => ({
  printHtmlDocument: printHtmlDocumentMock,
}));

describe("DocumentActions", () => {
  beforeEach(() => {
    renderDocumentMock.mockReset();
    queueDocumentPrintMock.mockReset();
    printHtmlDocumentMock.mockReset();
  });

  it("prints rendered HTML natively when server has no Gotenberg PDF renderer", async () => {
    renderDocumentMock.mockResolvedValue({
      mode: "html_fallback",
      document_output_id: null,
      file_key: null,
      download_url: null,
      html: "<html><body><h1>Invoice</h1></body></html>",
      title: "GST Invoice",
    });

    render(<DocumentActions templateCode="invoice_gst" sourceId="inv-1" />);
    await userEvent.click(screen.getByRole("button", { name: "PDF" }));
    await userEvent.click(await screen.findByText("Generate & open PDF"));

    expect(renderDocumentMock).toHaveBeenCalledWith({
      template_code: "invoice_gst",
      source_id: "inv-1",
      allow_html_fallback: true,
    });
    expect(printHtmlDocumentMock).toHaveBeenCalledWith(
      "<html><body><h1>Invoice</h1></body></html>",
    );
  });

  it("opens stored PDF download URL when server renders a PDF output", async () => {
    const openSpy = vi.spyOn(window, "open").mockReturnValue(null);
    renderDocumentMock.mockResolvedValue({
      mode: "pdf",
      document_output_id: "doc-42",
      file_key: "t/doc-42.pdf",
      download_url: "/api/documents/doc-42/download",
    });

    render(<DocumentActions templateCode="invoice_gst" sourceId="inv-2" />);
    await userEvent.click(screen.getByRole("button", { name: "PDF" }));
    await userEvent.click(await screen.findByText("Generate & open PDF"));

    expect(openSpy).toHaveBeenCalledWith("/api/documents/doc-42/download", "_blank");
    expect(printHtmlDocumentMock).not.toHaveBeenCalled();
    openSpy.mockRestore();
  });
});
