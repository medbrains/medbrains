import { waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/test-utils";
import { BackupAlertEmailsSection } from "./BackupAlertEmailsSection";

const { getEmailsMock, updateEmailsMock } = vi.hoisted(() => ({
  getEmailsMock: vi.fn(),
  updateEmailsMock: vi.fn(),
}));

vi.mock("@/services/settingsSetup.service", () => ({
  settingsSetupService: {
    getBackupAlertEmails: () => getEmailsMock(),
    updateBackupAlertEmails: (emails: string[]) => updateEmailsMock(emails),
  },
}));

describe("BackupAlertEmailsSection", () => {
  beforeEach(() => {
    getEmailsMock.mockReset();
    updateEmailsMock.mockReset();
  });

  it("loads existing alert emails and adds a new recipient", async () => {
    getEmailsMock.mockResolvedValue({ emails: ["owner@clinic.in"] });
    updateEmailsMock.mockResolvedValue({ emails: ["owner@clinic.in", "it@clinic.in"] });
    const user = userEvent.setup();

    render(<BackupAlertEmailsSection />);
    expect(await screen.findByText("owner@clinic.in")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Backup alert email"), "IT@Clinic.in");
    await user.click(screen.getByRole("button", { name: /Add email/i }));

    await waitFor(() =>
      expect(updateEmailsMock).toHaveBeenCalledWith(["owner@clinic.in", "it@clinic.in"]),
    );
    expect(await screen.findByText("it@clinic.in")).toBeInTheDocument();
  });

  it("rejects duplicate emails and removes an existing recipient", async () => {
    getEmailsMock.mockResolvedValue({ emails: ["owner@clinic.in"] });
    updateEmailsMock.mockResolvedValue({ emails: [] });
    const user = userEvent.setup();

    render(<BackupAlertEmailsSection />);
    expect(await screen.findByText("owner@clinic.in")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Backup alert email"), "owner@clinic.in");
    await user.click(screen.getByRole("button", { name: /Add email/i }));
    expect(await screen.findByText(/already on the alert list/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Remove owner@clinic.in" }));
    await waitFor(() => expect(updateEmailsMock).toHaveBeenCalledWith([]));
  });
});
