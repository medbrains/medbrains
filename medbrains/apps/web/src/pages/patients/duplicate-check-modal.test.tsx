import type { MpiMatchResult } from "@medbrains/types";
import type { TFunction } from "i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, userEvent } from "@/test/test-utils";

/**
 * A second UHID splits a patient's allergies and history across two records
 * (IPSG-1). Opening the likely match is the primary action; registering anyway
 * needs a reason, and that reason is recorded or the desk is told it was not.
 * The test runs without i18n resources, so labels are their keys.
 */
const recordPatientAccess = vi.fn();
const warning = vi.fn();
vi.mock("@/services/patients.service", () => ({ patientsService: { recordPatientAccess } }));
vi.mock("@/components/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/ui")>()),
  toast: { warning: (...args: unknown[]) => warning(...args) },
}));

const { DuplicateCheckModal, logDuplicateOverride } = await import("./duplicate-check-modal");

const match = (over: Partial<MpiMatchResult>): MpiMatchResult => ({
  id: "p1",
  uhid: "UH-1",
  first_name: "Lakshmi",
  last_name: "Devi",
  date_of_birth: "1968-03-12",
  phone: "9840012345",
  gender: "female",
  score: 0.6,
  pharmacy_customer: false,
  ...over,
});

/** Renders the modal over two candidates, the second the surer match. */
function renderModal() {
  const props = { onOpenPatient: vi.fn(), onCreateAnyway: vi.fn(), onClose: vi.fn() };
  render(
    <DuplicateCheckModal
      opened
      matches={[match({}), match({ id: "p2", uhid: "UH-2", score: 0.97 })]}
      {...props}
    />,
  );
  return props;
}

describe("DuplicateCheckModal", () => {
  beforeEach(() => {
    recordPatientAccess.mockReset();
    warning.mockReset();
  });

  it("makes opening the surest match the primary action", async () => {
    const props = renderModal();
    const open = screen.getByRole("button", { name: "duplicate.openThis" });
    // The seam's primary tone is Mantine's filled variant; secondary is the default one.
    expect(open).toHaveAttribute("data-variant", "filled");
    expect(screen.getByRole("button", { name: "createAnyway" })).toHaveAttribute(
      "data-variant",
      "default",
    );
    await userEvent.click(open);
    expect(props.onOpenPatient).toHaveBeenCalledWith(expect.objectContaining({ id: "p2" }));
  });

  it("will not register anyway without a reason of at least ten characters", async () => {
    const props = renderModal();
    await userEvent.click(screen.getByRole("button", { name: "createAnyway" }));
    const register = screen.getByRole("button", { name: "duplicate.registerNew" });
    await userEvent.click(register);
    expect(props.onCreateAnyway).not.toHaveBeenCalled();
    expect(screen.getByText("duplicate.reasonTooShort")).toBeInTheDocument();

    await userEvent.type(screen.getByRole("textbox"), "  short  ");
    await userEvent.click(register);
    expect(props.onCreateAnyway).not.toHaveBeenCalled();

    await userEvent.type(screen.getByRole("textbox"), "- mother, same phone");
    await userEvent.click(register);
    expect(props.onCreateAnyway).toHaveBeenCalledWith("short  - mother, same phone");
  });
});

describe("logDuplicateOverride", () => {
  const t = ((key: string) => key) as unknown as TFunction;

  it("records the reason on the new patient's access log", async () => {
    recordPatientAccess.mockResolvedValue({});
    await logDuplicateOverride("new-1", "Mother, same phone", t);
    expect(recordPatientAccess).toHaveBeenCalledWith("new-1", {
      access_type: "duplicate_override",
      notes: "Mother, same phone",
    });
    expect(warning).not.toHaveBeenCalled();
  });

  it("warns, and keeps the warning up, when the log fails", async () => {
    recordPatientAccess.mockRejectedValue(new Error("503"));
    await logDuplicateOverride("new-1", "Mother, same phone", t);
    expect(warning).toHaveBeenCalledWith(
      "duplicate.reasonNotLoggedBody",
      expect.objectContaining({ title: "duplicate.reasonNotLogged", autoClose: false }),
    );
  });
});
