import { describe, expect, it, vi } from "vitest";
import { framedPage, printFramed } from "./print-layout";

const frame = {
  title: "Visit summary",
  letterhead: { name: "Hospital 2", address: "1 Example Road", phone: null, logoUrl: null },
  patient: { name: "Synthetic Patient", uhid: "SYN-UHID-1", ageSex: "58 Y / Male" },
  printedAt: new Date("2026-12-03T05:00:00Z"),
};

describe("the framed print layout", () => {
  const page = framedPage(frame, "<p>Body</p>", "<div>Signature</div>");
  const doc = new DOMParser().parseFromString(page.body, "text/html");

  it("repeats both patient identifiers and the title in the running header", () => {
    const running = doc.querySelector("table.frame > thead")?.textContent ?? "";
    expect(running).toContain("Synthetic Patient");
    expect(running).toContain("SYN-UHID-1");
    expect(running).toContain("Visit summary");
    expect(page.css).toContain("table.frame > thead { display: table-header-group; }");
  });

  it("numbers the pages and names when, and in which zone, it was printed", () => {
    expect(page.css).toMatch(/@page \{ size: A4;/);
    expect(page.css).toMatch(/counter\(page\) " of " counter\(pages\) " · printed [^"]*2026/);
    expect(framedPage({ ...frame, size: "A5" }, "", "").css).toMatch(/@page \{ size: A5;/);
  });

  it("keeps rows, images and the closing signature block whole", () => {
    expect(page.css).toContain("tr, img, svg, .keep { break-inside: avoid; }");
    expect(page.css).toContain(".closing { break-inside: avoid; break-before: avoid; }");
    expect(doc.querySelector(".closing")?.textContent).toBe("Signature");
    expect(doc.querySelector(".lh .lh-name")?.textContent).toBe("Hospital 2");
  });
});

describe("printing an on-screen preview in the frame", () => {
  it("writes the preview under the repeated patient header via hidden iframe, even when pop-ups are blocked", () => {
    let written = "";
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      const el = origCreate(tag);
      if (tag === "iframe") {
        Object.defineProperty(el, "contentDocument", {
          value: { open: vi.fn(), write: (html: string) => (written += html), close: vi.fn() },
        });
        Object.defineProperty(el, "contentWindow", {
          value: { focus: vi.fn(), print: vi.fn(), addEventListener: vi.fn() },
        });
      }
      return el;
    });
    vi.spyOn(window, "open").mockReturnValue(null);
    expect(printFramed(frame, "<main>Preview</main>", "<style>.x{}</style>")).toBe(true);
    const doc = new DOMParser().parseFromString(written, "text/html");
    expect(doc.querySelector("table.frame > thead")?.textContent).toContain("SYN-UHID-1");
    expect(doc.querySelector("tbody main")?.textContent).toBe("Preview");
    expect(doc.querySelector(".lh")).toBeNull();
    vi.restoreAllMocks();
  });

  it("returns false when neither hidden iframe nor pop-up print window can open", () => {
    const fakeIframe = document.createElement("div") as unknown as HTMLIFrameElement;
    Object.defineProperty(fakeIframe, "contentDocument", { value: null });
    Object.defineProperty(fakeIframe, "contentWindow", { value: null });
    vi.spyOn(document, "createElement").mockReturnValue(fakeIframe);
    vi.spyOn(window, "open").mockReturnValue(null);
    expect(printFramed(frame, "", "")).toBe(false);
    vi.restoreAllMocks();
  });
});
