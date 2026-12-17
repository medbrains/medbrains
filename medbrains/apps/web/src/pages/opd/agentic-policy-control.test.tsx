import type { AgenticPolicyResponse, UpdateAgenticPolicyRequest } from "@medbrains/types";
import { P } from "@medbrains/types";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@/test/test-utils";
import { autonomyModeShortLabel } from "./agentic-policy-control";

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

const SAMPLE_RESPONSE: AgenticPolicyResponse = {
  policy: {
    registration_intake: "Off",
    triage_vitals: "DraftAndConfirm",
    opd_lifecycle: "DraftAndConfirm",
    lab_normal_dispatch: "Off",
    pharmacy_staging: "Off",
    housekeeping_turnover: "Off",
  },
  statutory_locks: [
    { lock: "ClinicalSignOff", allows_hands_free: false, basis: "explicit clinician sign-off" },
    { lock: "CriticalLabValue", allows_hands_free: false, basis: "immediate clinician read-back" },
  ],
};

const getAgenticPolicy = vi.fn<() => Promise<AgenticPolicyResponse>>();
const updateAgenticPolicy =
  vi.fn<(data: UpdateAgenticPolicyRequest) => Promise<AgenticPolicyResponse>>();

vi.mock("@medbrains/api/modules/opd", () => ({
  opdApi: {
    getAgenticPolicy: () => getAgenticPolicy(),
    updateAgenticPolicy: (data: UpdateAgenticPolicyRequest) => updateAgenticPolicy(data),
  },
}));

let grantedPerms = new Set<string>([P.OPD.QUEUE.VIEW, P.ADMIN.SETTINGS.GENERAL_MANAGE]);
vi.mock("@medbrains/stores", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@medbrains/stores")>()),
  useHasPermission: (perm: string) => grantedPerms.has(perm),
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: unknown) =>
      typeof fallback === "string"
        ? fallback
        : ((fallback as { defaultValue?: string } | undefined)?.defaultValue ?? key),
  }),
}));

const { OpdAgenticPolicyControl } = await import("./agentic-policy-control");

/** Open the switchboard modal and select Hands-Free for OPD lifecycle. */
async function selectOpdHandsFree(user: ReturnType<typeof userEvent.setup>) {
  const trigger = await screen.findByRole("button", { name: /AI Autonomy: HITL/i });
  await user.click(trigger);
  const [opdSelect] = await screen.findAllByLabelText("OPD order-aware auto-finish");
  await user.click(opdSelect);
  const options = await screen.findAllByRole("option", { name: "Hands-Free (Auto)", hidden: true });
  const visible =
    options.find((el) => el.closest("[data-combobox-dropdown]") !== null) ?? options[2];
  await user.click(visible);
}

describe("OpdAgenticPolicyControl", () => {
  beforeEach(() => {
    grantedPerms = new Set([P.OPD.QUEUE.VIEW, P.ADMIN.SETTINGS.GENERAL_MANAGE]);
    getAgenticPolicy.mockReset().mockResolvedValue(SAMPLE_RESPONSE);
    updateAgenticPolicy.mockReset().mockImplementation(async (req) => ({
      policy: req.policy,
      statutory_locks: SAMPLE_RESPONSE.statutory_locks,
    }));
  });

  it("maps autonomy modes to concise trigger labels", () => {
    expect(autonomyModeShortLabel(undefined)).toBe("Off");
    expect(autonomyModeShortLabel("Off")).toBe("Off");
    expect(autonomyModeShortLabel("DraftAndConfirm")).toBe("HITL");
    expect(autonomyModeShortLabel("HandsFree")).toBe("Auto");
  });

  it("hides control and skips fetch without OPD queue view permission", () => {
    grantedPerms = new Set();
    render(<OpdAgenticPolicyControl />);
    expect(screen.queryByRole("button", { name: /AI Autonomy/i })).toBeNull();
    expect(getAgenticPolicy).not.toHaveBeenCalled();
  });

  it("opens switchboard modal, renders statutory hard locks, and saves admin updates", async () => {
    const user = userEvent.setup();
    render(<OpdAgenticPolicyControl />);
    await selectOpdHandsFree(user);
    expect(screen.getByText("Always Human-Locked")).toBeInTheDocument();
    expect(screen.getByText("ClinicalSignOff")).toBeInTheDocument();
    await waitFor(() =>
      expect(updateAgenticPolicy).toHaveBeenCalledWith({
        policy: { ...SAMPLE_RESPONSE.policy, opd_lifecycle: "HandsFree" },
      }),
    );
  });

  it("renders read-only controls when user can view OPD but cannot manage settings", async () => {
    grantedPerms = new Set([P.OPD.QUEUE.VIEW]);
    const user = userEvent.setup();
    render(<OpdAgenticPolicyControl />);
    await user.click(await screen.findByRole("button", { name: /AI Autonomy: HITL/i }));
    const [opdSelect] = await screen.findAllByLabelText("OPD order-aware auto-finish");
    expect(opdSelect).toBeDisabled();
  });

  it("shows honest save error alert if updating policy fails", async () => {
    updateAgenticPolicy.mockRejectedValueOnce(new Error("server 503"));
    const user = userEvent.setup();
    render(<OpdAgenticPolicyControl />);
    await selectOpdHandsFree(user);
    expect(await screen.findByText("Could not save change")).toBeInTheDocument();
  });

  it("shows honest load error instead of pretending policy is Off", async () => {
    getAgenticPolicy.mockRejectedValueOnce(new Error("network down"));
    const user = userEvent.setup();
    render(<OpdAgenticPolicyControl />);
    await user.click(await screen.findByRole("button", { name: /AI Autonomy: Unavailable/i }));
    expect(await screen.findByText("Could not load autonomy policy")).toBeInTheDocument();
  });
});
