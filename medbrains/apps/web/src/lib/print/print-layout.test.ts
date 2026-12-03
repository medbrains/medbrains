import { describe, expect, it } from "vitest";
import { framedPage } from "./print-layout";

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
