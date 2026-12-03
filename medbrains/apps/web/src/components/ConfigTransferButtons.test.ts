import { describe, expect, it, vi } from "vitest";

vi.mock("@medbrains/api/modules/setup", () => ({ setupApi: {} }));

const { readConfigBundle } = await import("./ConfigTransferButtons");

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe("readConfigBundle", () => {
  it("refuses a logo picked into Import config and says where a logo goes", async () => {
    const logo = new File([PNG_BYTES], "emblem.png", { type: "image/png" });
    await expect(readConfigBundle(logo)).rejects.toThrow(/Branding → Choose emblem image/);
    await expect(readConfigBundle(logo)).rejects.not.toThrow(/Unexpected token/);
  });

  it("refuses a .json file that is not JSON without the parser's wording", async () => {
    const broken = new File(["not json"], "medbrains-config.json", { type: "application/json" });
    await expect(readConfigBundle(broken)).rejects.toThrow(
      "That file is not a readable configuration export. Export it again.",
    );
  });

  it("reads an exported bundle", async () => {
    const bundle = { exported_at: "2026-12-03T00:00:00Z", settings: [] };
    const file = new File([JSON.stringify(bundle)], "medbrains-config-2026-12-03.json", {
      type: "application/json",
    });
    await expect(readConfigBundle(file)).resolves.toEqual(bundle);
  });
});
