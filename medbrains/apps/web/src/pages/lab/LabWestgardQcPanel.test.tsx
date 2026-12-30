import { usePermissionStore } from "@medbrains/stores";
import { P } from "@medbrains/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, userEvent, waitFor } from "@/test/test-utils";
import { LabWestgardQcPanel } from "./LabWestgardQcPanel";
import { QcResultsSection } from "./qc-results";

const svc = vi.hoisted(() => ({ listQcResults: vi.fn(), listReagentLots: vi.fn() }));
vi.mock("@/services/lab.service", () => ({ labService: svc }));

const lot = (id: string, reagent_name: string, lot_number: string) =>
  Object.assign({ id, reagent_name, lot_number });
const run = (obs: string | null, d: string, level = "L1", lot_id = "lot-1", status = "accepted") =>
  Object.assign(
    { id: d + level, test_id: "test-12345678", lot_id, level, status, run_date: d },
    { target_mean: "100", target_sd: "5", observed_value: obs },
  );

beforeEach(() => {
  svc.listQcResults.mockReset().mockResolvedValue([]);
  svc.listReagentLots.mockReset().mockResolvedValue([]);
});
afterEach(() => usePermissionStore.getState().clearPermissions());

describe("LabWestgardQcPanel and Lab QC permission gating", () => {
  it("fails closed with danger alert when QC results query fails", async () => {
    svc.listQcResults.mockRejectedValue(new Error("503"));
    render(<LabWestgardQcPanel />);
    expect(await screen.findByText("Could not load Westgard QC status")).toBeInTheDocument();
    expect(screen.queryByText("Cross-level IQC in control")).not.toBeInTheDocument();
  });
  it("fails closed when reagent lots query fails even if QC runs succeed", async () => {
    svc.listQcResults.mockResolvedValue([run("100", "2026-12-01")]);
    svc.listReagentLots.mockRejectedValue(new Error("timeout"));
    render(<LabWestgardQcPanel />);
    expect(await screen.findByText("Could not load Westgard QC status")).toBeInTheDocument();
  });
  it("shows empty guidance for missing stats or non-array payloads", async () => {
    svc.listQcResults.mockResolvedValueOnce([run(null, "2026-12-01")]).mockResolvedValueOnce(null);
    const { unmount } = render(<LabWestgardQcPanel />);
    expect(await screen.findByText(/Record QC runs with target mean and SD/)).toBeInTheDocument();
    unmount();
    render(<LabWestgardQcPanel />);
    expect(await screen.findByText(/Record QC runs with target mean and SD/)).toBeInTheDocument();
  });
  it("sorts out-of-order run dates chronologically so latest 1_3s locks release", async () => {
    svc.listReagentLots.mockResolvedValue([lot("lot-1", "Glucose", "G-42")]);
    svc.listQcResults.mockResolvedValue([run("116", "2026-12-03"), run("100", "2026-12-01")]);
    render(<LabWestgardQcPanel />);
    expect(await screen.findByText(/Patient release locked on 1/)).toBeInTheDocument();
    expect(screen.getByText("Glucose · G-42")).toBeInTheDocument();
    expect(screen.getByText("1_3s")).toBeInTheDocument();
    expect(screen.getByText("LOCKED")).toBeInTheDocument();
  });
  it("flags 1_2s as warning only while keeping release gate OPEN", async () => {
    svc.listReagentLots.mockResolvedValue([lot("lot-1", "Sodium", "NA-7")]);
    svc.listQcResults.mockResolvedValue([run("101", "2026-12-01"), run("111", "2026-12-02")]);
    render(<LabWestgardQcPanel />);
    expect(await screen.findByText("1_2s")).toBeInTheDocument();
    expect(screen.getByText("OPEN")).toBeInTheDocument();
    expect(screen.getByText("Cross-level IQC in control")).toBeInTheDocument();
  });
  it("locks release on cross-level 2_2s violation across L1 and L2", async () => {
    svc.listReagentLots.mockResolvedValue([lot("lot-2", "Creatinine", "CR-9")]);
    svc.listQcResults.mockResolvedValue([
      run("111", "2026-12-01", "L1", "lot-2"),
      run("112", "2026-12-02", "L2", "lot-2"),
    ]);
    render(<LabWestgardQcPanel />);
    expect(await screen.findByText(/Creatinine · CR-9:.*2_2s/)).toBeInTheDocument();
    expect(screen.getByText("LOCKED")).toBeInTheDocument();
  });
  it("sorts L3/L1/L2 levels via localeCompare, locks R_4s, and truncates unknown lot id", async () => {
    svc.listQcResults.mockResolvedValue([
      run("100", "2026-12-01", "L3", "lot-unknown99"),
      run("111", "2026-12-02", "L2", "lot-unknown99"),
      run("89", "2026-12-03", "L1", "lot-unknown99"),
    ]);
    render(<LabWestgardQcPanel />);
    expect(await screen.findByText("lot-unkn")).toBeInTheDocument();
    expect(screen.getByText("L1, L2, L3")).toBeInTheDocument();
    expect(screen.getByText("1_2s, R_4s")).toBeInTheDocument();
  });
  it("computes Six Sigma quality metric and flags invalid CV% <= 0", async () => {
    const user = userEvent.setup();
    render(<LabWestgardQcPanel />);
    expect(await screen.findByText("6.29σ · World Class (>=6σ)")).toBeInTheDocument();
    const cv = screen.getByLabelText("CV (%)");
    await user.clear(cv);
    expect(await screen.findByText("Enter CV% > 0")).toBeInTheDocument();
    await user.type(cv, "4");
    expect(await screen.findByText("2.20σ · Unacceptable (<3σ)")).toBeInTheDocument();
  });
  it("gates QcResultsSection create and failed-run review actions on lab QC permissions", async () => {
    svc.listQcResults.mockResolvedValue([run("120", "2026-12-01", "L1", "lot-1", "rejected")]);
    const { unmount } = render(<QcResultsSection />);
    await waitFor(() => expect(svc.listQcResults).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "addQcResult" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "qc.review" })).not.toBeInTheDocument();
    unmount();
    usePermissionStore.getState().setPermissions("lab", [P.LAB.QC_CREATE, P.LAB.QC_MANAGE]);
    render(<QcResultsSection />);
    expect(await screen.findByRole("button", { name: "addQcResult" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "qc.review" })).toBeInTheDocument();
  });
});
