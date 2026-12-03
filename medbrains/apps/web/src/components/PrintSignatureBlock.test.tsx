import type { PrintSignatureData } from "@medbrains/types";
import { describe, expect, it } from "vitest";
import { signatureArea } from "@/components/Lab/LabReportPrint";
import { render, screen } from "@/test/test-utils";
import { PrintSignatureBlock, signedInWords } from "./PrintSignatureBlock";

const signed: PrintSignatureData = {
  signed_at: "2026-08-21T11:22:00Z",
  signer_name: "Dr Meera Nair",
  signer_registration: "TNMC 51234",
  display_image_url: null,
  display_block: null,
  verify_ref: "abcdef0123456789",
  verify_url: null,
  legal_class: "clinical",
};
const withImage = { ...signed, display_image_url: "data:image/png;base64,AAAA" };

describe("a printed signature area", () => {
  it("prints lines to sign by hand when a saved record has no e-signature", () => {
    render(<PrintSignatureBlock signatures={[]} label="Prescriber" />);
    expect(screen.getByText("Doctor's signature")).toBeVisible();
    expect(screen.getByText("Date & time")).toBeVisible();
    expect(screen.getByText("Seal")).toBeVisible();
    expect(screen.queryByText(/Not signed|Name|Reg\. no\.|not digitally verified/)).toBeNull();
    // The lab report keeps its own "Not signed" wording for an unreleased report.
    expect(signatureArea([])).toContain("Not signed");
  });

  it("prints who signed, their registration number and when, in words, when there is no image", () => {
    render(<PrintSignatureBlock signatures={[signed]} />);
    const words = screen.getByText(
      /^Signed in MedBrains by Dr Meera Nair, Reg\. no\. TNMC 51234, /,
    );
    // The time names its zone, so nobody reads UTC as hospital time.
    expect(words).toHaveTextContent(/, 2026-08-21 11:22 UTC$/);
    // The name is plain text: never drawn in a script font.
    expect(words).not.toHaveStyle({ fontFamily: "cursive" });
    expect(signedInWords({ ...signed, signer_registration: null })).not.toContain("Reg. no.");
    expect(signatureArea([signed, signed]).match(/Signed in MedBrains by/g)).toHaveLength(1);
  });

  it("prints the signer's own image when they have one", () => {
    render(<PrintSignatureBlock signatures={[withImage]} />);
    expect(screen.getByRole("img", { name: "Signature of Dr Meera Nair" })).toBeVisible();
    expect(screen.queryByText(/Signed in MedBrains by/)).not.toBeInTheDocument();
    expect(signatureArea([withImage])).toContain(
      '<img class="sigimg" src="data:image/png;base64,AAAA"',
    );
  });
});
