import type { CheckedSignedDocument } from "@medbrains/types";
import { Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/test-utils";
import { VerifySignaturePage } from "./verify-signature";

/**
 * The public check says in words which algorithm signed the document, so a
 * reader can tell a post-quantum signature from a classical one, and an
 * algorithm the server does not know reads as "Not recognised", never blank.
 */

const answer: { current: CheckedSignedDocument | null } = vi.hoisted(() => ({ current: null }));

vi.mock("@/services/signature.service", () => ({
  signatureService: { verifySignatureLink: async () => answer.current },
}));

const DOC: CheckedSignedDocument = {
  status: "unchanged",
  document_type: "discharge_summary",
  signer_name: "Dr A Rao",
  signer_registration: null,
  signer_council: null,
  facility: "Test Hospital",
  signed_at: "2026-12-03T10:00:00Z",
  key_status: "active",
  key_revoked_on: null,
  signed_with: "Ed25519",
  unchanged: true,
  signature_intact: true,
};

/** Renders the page for a token, as the QR link opens it. */
function openCheck(doc: CheckedSignedDocument) {
  answer.current = doc;
  render(
    <Routes>
      <Route path="/verify/:token" element={<VerifySignaturePage />} />
    </Routes>,
    { initialEntries: [`/verify/${"a".repeat(64)}`] },
  );
}

describe("VerifySignaturePage signed-with line", () => {
  it("names the algorithm that signed the document", async () => {
    openCheck(DOC);
    expect(await screen.findByText("Signed with")).toBeInTheDocument();
    expect(screen.getByText("Ed25519")).toBeInTheDocument();
  });

  it("says Not recognised for an algorithm the server does not know", async () => {
    openCheck({ ...DOC, signed_with: null, signature_intact: false });
    expect(await screen.findByText("Not recognised")).toBeInTheDocument();
  });
});
