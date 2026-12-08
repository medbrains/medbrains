/** Tests for integrated HIS branding/logo upload and 1-click clinical setup cards (CP-2b.2a). */
import { setupApi } from "@medbrains/api/modules/setup";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@/test/test-utils";
import { BrandingLogoCard, ClinicalSeedCard } from "./his-setup-cards";

const held = vi.hoisted(() => new Set<string>());
/** Grants one or more permission codes for the active test case. */
function grant(...codes: string[]) {
  for (const c of codes) held.add(c);
}
vi.mock("@medbrains/stores", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@medbrains/stores")>()),
  useHasPermission: (code: string) => held.has(code),
}));

describe("HIS branding and clinical setup cards", () => {
  beforeEach(() => {
    held.clear();
    vi.restoreAllMocks();
  });

  it("gates completeness query and actions when setup permissions are absent", () => {
    const checkSpy = vi.spyOn(setupApi, "completenessCheck");
    render(<BrandingLogoCard defaultName="City Care" />);
    render(<ClinicalSeedCard bricks={["opd"]} />);
    expect(checkSpy).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /save branding/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /seed clinical setup/i })).toBeDisabled();
  });

  it("saves hospital display name and seeds clinical departments & module masters", async () => {
    const user = userEvent.setup();
    grant(
      "admin.settings.general.manage",
      "admin.settings.branding.manage",
      "admin.settings.departments.create",
      "admin.settings.modules.manage",
    );
    vi.spyOn(setupApi, "completenessCheck").mockResolvedValue({
      departments: 8,
      users: 4,
      roles: 6,
      services: 20,
      locations: 3,
    } as never);
    const brandSpy = vi.spyOn(setupApi, "updateBranding").mockResolvedValue({} as never);
    const deptSpy = vi.spyOn(setupApi, "seedDepartmentTemplate").mockResolvedValue({ created: 6 });
    const masterSpy = vi
      .spyOn(setupApi, "seedModuleMasters")
      .mockResolvedValue({ status: "ok", seeded: ["opd"] });

    render(<BrandingLogoCard defaultName="Apollo Care" />);
    render(<ClinicalSeedCard bricks={["opd", "pharmacy"]} />);
    expect(await screen.findByText("8 departments")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /save branding/i }));
    await waitFor(() =>
      expect(brandSpy).toHaveBeenCalledWith({ key: "display_name", value: "Apollo Care" }),
    );
    expect(await screen.findByText(/branding saved/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /seed clinical setup/i }));
    await waitFor(() => expect(deptSpy).toHaveBeenCalledTimes(1));
    expect(masterSpy).toHaveBeenCalledWith({ module_code: "opd" });
    expect(masterSpy).toHaveBeenCalledWith({ module_code: "pharmacy" });
    expect(await screen.findByText(/created 6 dept/i)).toBeInTheDocument();
  });

  it("rejects oversized logo, gates module seeding permission, and skips modules when bricks empty", async () => {
    const user = userEvent.setup();
    grant("admin.settings.branding.manage", "admin.settings.departments.create");
    const brandSpy = vi.spyOn(setupApi, "updateBranding").mockResolvedValue({} as never);
    const deptSpy = vi.spyOn(setupApi, "seedDepartmentTemplate").mockResolvedValue({ created: 4 });
    const masterSpy = vi.spyOn(setupApi, "seedModuleMasters");

    const { container, rerender } = render(
      <>
        <BrandingLogoCard defaultName="Test" />
        <ClinicalSeedCard bricks={["opd"]} />
      </>,
    );
    expect(screen.getByRole("button", { name: /seed clinical setup/i })).toBeDisabled();

    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]');
    expect(fileInput).not.toBeNull();
    if (fileInput) {
      const okFile = new File([new Uint8Array(16)], "ok.png", { type: "image/png" });
      await user.upload(fileInput, okFile);
      const big = new File([new Uint8Array(200 * 1024 + 1)], "big.png", { type: "image/png" });
      await user.upload(fileInput, big);
    }
    expect(await screen.findByText(/200 KB or smaller/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /save branding/i }));
    await waitFor(() => expect(brandSpy).toHaveBeenCalledTimes(1));
    expect(brandSpy).not.toHaveBeenCalledWith(expect.objectContaining({ key: "logo_url" }));

    rerender(
      <>
        <BrandingLogoCard defaultName="Test" />
        <ClinicalSeedCard bricks={[]} />
      </>,
    );
    await user.click(screen.getByRole("button", { name: /seed clinical setup/i }));
    await waitFor(() => expect(deptSpy).toHaveBeenCalledTimes(1));
    expect(masterSpy).not.toHaveBeenCalled();
  });

  it("reports partial failures on logo upload and module seeding", async () => {
    const user = userEvent.setup();
    grant(
      "admin.settings.branding.manage",
      "admin.settings.departments.create",
      "admin.settings.modules.manage",
    );
    vi.spyOn(setupApi, "updateBranding")
      .mockResolvedValueOnce({} as never)
      .mockRejectedValueOnce(new Error("storage full"));
    vi.spyOn(setupApi, "seedDepartmentTemplate").mockResolvedValue({ created: 3 });
    vi.spyOn(setupApi, "seedModuleMasters").mockRejectedValueOnce(new Error("timeout"));
    const { container } = render(<BrandingLogoCard defaultName="Metro Care" />);
    render(<ClinicalSeedCard bricks={["opd"]} />);
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (input) await user.upload(input, new File(["png"], "logo.png", { type: "image/png" }));
    await screen.findByAltText(/hospital logo preview/i);
    await user.click(screen.getByRole("button", { name: /save branding/i }));
    expect(await screen.findByText(/logo failed: storage full/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /seed clinical setup/i }));
    expect(await screen.findByText(/failed on opd: timeout/i)).toBeInTheDocument();
  });
});
