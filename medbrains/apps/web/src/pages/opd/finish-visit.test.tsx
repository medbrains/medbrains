import { fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/test-utils";

const opd = vi.hoisted(() => ({
  listQueue: vi.fn(),
  listDiagnoses: vi.fn(),
  listPrescriptions: vi.fn(),
  completeQueueEntry: vi.fn(),
}));
vi.mock("@/services/opd.service", () => ({ opdService: opd }));
vi.mock("@medbrains/stores", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@medbrains/stores")>()),
  useHasAllPermissions: () => true,
  useHasAnyPermission: () => true,
}));

const { FinishVisitBar } = await import("./open-visits");

const encounter = { id: "e1", encounter_date: "2026-12-03" };
const row = { id: "q1", encounter_id: "e1", status: "in_consultation", kind: "primary" };

describe("FinishVisitBar", () => {
  it("asks before finishing on Ctrl+Enter, even with nothing missing, and finishes nothing itself", async () => {
    opd.listQueue.mockResolvedValue([row]);
    opd.listDiagnoses.mockResolvedValue([{ id: "d1" }]);
    opd.listPrescriptions.mockResolvedValue([
      { prescription: { id: "rx1", is_signed: true }, items: [{}] },
    ]);
    render(<FinishVisitBar encounter={encounter} onFinished={() => undefined} />);
    await screen.findByRole("button", { name: "Finish visit" });
    fireEvent.keyDown(document.body, { key: "Enter", code: "Enter", ctrlKey: true });
    const dialog = await screen.findByRole("dialog", { name: "Finish this visit?" });
    expect(dialog).toHaveTextContent("Nothing is missing.");
    expect(opd.completeQueueEntry).not.toHaveBeenCalled();
  });
});
