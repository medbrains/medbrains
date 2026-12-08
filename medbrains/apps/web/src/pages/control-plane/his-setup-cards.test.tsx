/** Tests for integrated HIS branding/logo upload and 1-click clinical setup cards (CP-2b.2a). */
import { setupApi } from "@medbrains/api/modules/setup";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@/test/test-utils";
import { BrandingLogoCard, ClinicalSeedCard } from "./his-setup-cards";

const held = vi.hoisted(() => new Set<string>());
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
    render(
      <>
        <BrandingLogoCard defaultName="City Care" />
        <ClinicalSeedCard bricks={["opd"]} />
      </>,
    );
    expect(checkSpy).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /save branding/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /seed clinical setup/i })).toBeDisabled();
  });

  it("saves hospital display name and seeds clinical departments & module masters", async () => {
    const user = userEvent.setup();
    held.add("admin.settings.general.manage");
    held.add("admin.settings.branding.manage");
    held.add("admin.settings.departments.create");
    held.add("admin.settings.modules.manage");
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

    render(
      <>
        <BrandingLogoCard defaultName="Apollo Care" />
        <ClinicalSeedCard bricks={["opd", "pharmacy"]} />
      </>,
    );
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
    held.add("admin.settings.branding.manage");
    held.add("admin.settings.departments.create");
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
});
