import { usePermissionStore } from "@medbrains/stores";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, userEvent, waitFor } from "@/test/test-utils";
import { DocumentsPage } from "./documents";
import { RegulatoryPage } from "./regulatory";

/**
 * Authorization rule 8: a screen without a read's permission must not send it.
 *
 * A nurse opening tabs on Regulatory or Documents sent list reads the server
 * refuses (the daily crawl's 403s). Each test opens every tab it can see; each
 * service is a recorder, so a call is a request that would have reached the server.
 */

const calls = new Set<string>();

/** A service whose every method records its name and answers an empty list. */
function recorder() {
  return new Proxy(
    {},
    {
      get: (_t, name: string) => async () => {
        calls.add(name);
        return [];
      },
    },
  );
}

vi.mock("@/services/regulatory.service", () => ({ regulatoryService: recorder() }));
vi.mock("@/services/documents.service", () => ({ documentsService: recorder() }));

const NURSE = ["regulatory.dashboard.view", "regulatory.adr.list", "documents.templates.list"];
const REGULATORY_READS = {
  listChecklists: "Checklists",
  listMvReports: null,
  listPcpndtForms: "PCPNDT Forms",
  listRegulatorySubmissions: "Submissions",
  listMockSurveys: "Mock Surveys",
};

beforeEach(() => calls.clear());
afterEach(() => usePermissionStore.getState().clearPermissions());

/** Open every visible tab, then let their queries fire before asserting what was (not) sent. */
async function openEveryTab() {
  for (const tab of screen.getAllByRole("tab")) await userEvent.click(tab);
  await new Promise((r) => setTimeout(r, 30));
}

describe("the Regulatory page", () => {
  it("sends no list read a nurse lacks, and hides those tabs", async () => {
    usePermissionStore.getState().setPermissions("nurse", NURSE);
    render(<RegulatoryPage />);
    await openEveryTab();
    expect(calls.has("listAdrReports")).toBe(true);
    for (const [read, tab] of Object.entries(REGULATORY_READS)) {
      expect([read, calls.has(read)]).toEqual([read, false]);
      if (tab) expect(screen.queryByRole("tab", { name: tab })).toBeNull();
    }
    expect(screen.getByRole("tab", { name: "ADR & Device Reports" })).toBeInTheDocument();
    expect(screen.getByText("Your role cannot view device reports")).toBeInTheDocument();
  });

  it("sends every list read for a role holding each code", async () => {
    usePermissionStore
      .getState()
      .setPermissions("custom", [
        ...NURSE,
        "regulatory.checklists.list",
        "regulatory.materiovigilance.list",
        "regulatory.pcpndt.list",
        "regulatory.submissions.list",
      ]);
    render(<RegulatoryPage />);
    await openEveryTab();
    for (const read of Object.keys(REGULATORY_READS)) {
      await waitFor(() => expect([read, calls.has(read)]).toEqual([read, true]));
    }
  });

  it("gates the Submissions tab on regulatory.submissions.list, not calendar.manage", async () => {
    usePermissionStore
      .getState()
      .setPermissions("custom", ["regulatory.dashboard.view", "regulatory.calendar.manage"]);
    render(<RegulatoryPage />);
    await openEveryTab();
    expect(screen.queryByRole("tab", { name: "Submissions" })).toBeNull();
    expect(calls.has("listRegulatorySubmissions")).toBe(false);
  });
});

describe("the Documents page", () => {
  it("sends neither generated-documents nor review reads to a nurse", async () => {
    usePermissionStore.getState().setPermissions("nurse", NURSE);
    render(<DocumentsPage />);
    await openEveryTab();
    expect(calls.has("listDocumentOutputs")).toBe(false);
    expect(calls.has("listReviewSchedule")).toBe(false);
    expect(screen.queryByRole("tab", { name: "Generated Documents" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Review Schedule" })).toBeNull();
  });

  it("reads review dates without the template list when templates are not held", async () => {
    usePermissionStore
      .getState()
      .setPermissions("custom", ["documents.printers.list", "documents.review.list"]);
    render(<DocumentsPage />);
    await openEveryTab();
    expect(calls.has("listReviewSchedule")).toBe(true);
    expect(calls.has("listDocumentTemplates")).toBe(false);
    expect(calls.has("listDocumentOutputs")).toBe(false);
  });

  it("sends both reads to a role holding their codes", async () => {
    usePermissionStore
      .getState()
      .setPermissions("custom", [
        "documents.templates.list",
        "documents.audit.list",
        "documents.review.list",
      ]);
    render(<DocumentsPage />);
    await openEveryTab();
    await waitFor(() => expect(calls.has("listDocumentOutputs")).toBe(true));
    await waitFor(() => expect(calls.has("listReviewSchedule")).toBe(true));
  });
});
