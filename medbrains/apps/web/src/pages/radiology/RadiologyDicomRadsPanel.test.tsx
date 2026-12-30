import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RadiologyReportForm } from "./RadiologyAiDraftBar";

vi.mock("@/hooks/useAiEnabled", () => ({
  useAiEnabled: () => ({ enabled: false }),
}));

/** Stateful harness mounting RadiologyReportForm for end-to-end DICOM W/L, RADS, and critical read-back tests. */
function Harness({ onSubmit }: { onSubmit: () => void }) {
  const [findings, setFindings] = useState("");
  const [impression, setImpression] = useState("");
  const [recommendations, setRecommendations] = useState("");
  const [isCritical, setIsCritical] = useState(false);

  return (
    <RadiologyReportForm
      patientId="pat-1"
      bodyPart="Chest"
      clinicalIndication="Shortness of breath"
      findings={findings}
      impression={impression}
      recommendations={recommendations}
      isCritical={isCritical}
      submitting={false}
      onFindingsChange={setFindings}
      onImpressionChange={setImpression}
      onRecommendationsChange={setRecommendations}
      onCriticalChange={setIsCritical}
      onSubmit={onSubmit}
    />
  );
}

describe("RadiologyDicomRadsPanel & RadiologyReportForm safety guard", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("stamps DICOM W/L presets, warns on elevated RADS 4–6, and enforces critical read-back lock", () => {
    const onSubmit = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <MantineProvider>
        <QueryClientProvider client={client}>
          <Harness onSubmit={onSubmit} />
        </QueryClientProvider>
      </MantineProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "CR" }));
    fireEvent.click(screen.getByRole("button", { name: /Chest X-Ray/i }));
    const findingsBox = screen.getByLabelText(/Findings/i) as HTMLTextAreaElement;
    expect(findingsBox.value).toContain("[Reviewed Chest X-Ray · W:4096 / L:2048]");
    // Clicking again does not duplicate the tag.
    fireEvent.click(screen.getByRole("button", { name: /Chest X-Ray/i }));
    expect(findingsBox.value.split("Reviewed Chest X-Ray").length).toBe(2);

    fireEvent.click(screen.getByRole("button", { name: "CAT 5" }));
    expect(screen.getByText(/Elevated RADS Category/i)).toBeTruthy();
    expect((screen.getByLabelText(/Impression/i) as HTMLTextAreaElement).value).toContain(
      "[RADS CAT 5: Highly Suggestive]",
    );

    fireEvent.click(screen.getByLabelText("Critical Finding"));
    const submitBtn = screen.getByRole("button", { name: "Submit Report" }) as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText(/Notified clinician/i), {
      target: { value: "Dr. Arvind Rao (ER MO)" },
    });
    expect(submitBtn.disabled).toBe(true);

    fireEvent.click(screen.getByLabelText(/Clinician read-back confirmed/i));
    expect(submitBtn.disabled).toBe(false);

    fireEvent.click(submitBtn);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect((screen.getByLabelText(/Recommendations/i) as HTMLTextAreaElement).value).toContain(
      "[CRITICAL READ-BACK CONFIRMED: Dr. Arvind Rao (ER MO)]",
    );
  });
});
