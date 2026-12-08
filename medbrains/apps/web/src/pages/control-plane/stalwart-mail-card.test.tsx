/** Tests for the opt-in hardened Stalwart mail setup card in Control Plane Studio (CP-2c.2). */
import { adminApi } from "@medbrains/api/modules/admin";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@/test/test-utils";
import { StalwartMailSetupCard } from "./stalwart-mail-card";

const held = vi.hoisted(() => new Set<string>());
vi.mock("@medbrains/stores", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@medbrains/stores")>()),
  useHasPermission: (code: string) => held.has(code),
}));

describe("StalwartMailSetupCard", () => {
  beforeEach(() => {
    held.clear();
    vi.restoreAllMocks();
  });

  it("stays strictly opt-in OFF by default without calling mail endpoints", () => {
    const statusSpy = vi.spyOn(adminApi, "getDomainStatus");
    render(<StalwartMailSetupCard />);
    expect(screen.getByText("Optional — OFF")).toBeInTheDocument();
    expect(statusSpy).not.toHaveBeenCalled();
  });

  it("disables domain provisioning when admin settings permission is absent", async () => {
    const user = userEvent.setup();
    render(<StalwartMailSetupCard />);
    await user.click(screen.getByRole("switch", { name: /enable medbrains-managed/i }));
    expect(screen.getByRole("button", { name: /provision hardened domain/i })).toBeDisabled();
  });

  it("provisions a hardened domain, displays strict DNS records, and surfaces errors", async () => {
    const user = userEvent.setup();
    held.add("admin.settings.general.manage");
    const statusSpy = vi.spyOn(adminApi, "getDomainStatus").mockResolvedValue({
      domain: "hospital.org",
      all_ok: false,
      records: [],
    });
    const provisionSpy = vi
      .spyOn(adminApi, "provisionMailDomain")
      .mockRejectedValueOnce(new Error("stalwart offline"))
      .mockResolvedValueOnce({
        domain: "care.org",
        dns_records: [
          {
            record_type: "TXT",
            host: "_dmarc.care.org",
            value: "v=DMARC1; p=reject; sp=reject; adkim=s; aspf=s",
          },
          { record_type: "TXT", host: "care.org", value: "v=spf1 mx -all" },
        ],
      });

    render(<StalwartMailSetupCard />);
    await user.click(screen.getByRole("switch", { name: /enable medbrains-managed/i }));
    expect(await screen.findByText("DNS propagation pending")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /refresh dns/i }));
    await waitFor(() => expect(statusSpy).toHaveBeenCalledTimes(2));

    const input = screen.getByLabelText(/hospital mail domain/i);
    await user.type(input, "care.org");
    await user.click(screen.getByRole("button", { name: /provision hardened domain/i }));
    expect(await screen.findByText(/stalwart offline/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /provision hardened domain/i }));
    await waitFor(() => expect(provisionSpy).toHaveBeenCalledTimes(2));
    expect(await screen.findByTestId("stalwart-dns-table")).toHaveTextContent("p=reject");
    expect(screen.getByTestId("stalwart-dns-table")).toHaveTextContent("v=spf1 mx -all");
    expect(screen.getByText(/update your custom domain in domains & email/i)).toBeInTheDocument();

    const writeText = vi
      .fn()
      .mockRejectedValueOnce(new Error("denied"))
      .mockResolvedValueOnce(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await user.click(screen.getByRole("button", { name: /copy command/i }));
    expect(await screen.findByText(/clipboard unavailable/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /copy command/i }));
    expect(await screen.findByText("Copied")).toBeInTheDocument();
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("openssl rand -hex 32"));
  });
});
