/** Unit tests for standalone .env and scalable Kubernetes Helm values.yaml deploy kit generator (CP-2d.2). */
import { describe, expect, it, vi } from "vitest";
import { buildDeployKit, downloadTextFile, sanitizeHostSlug } from "./deploy-kit";

const BASE_SCALE = {
  campuses: 2,
  total_beds: 180,
  icu_beds: 20,
  clinical_seats: 240,
  has_radiology_pacs: true,
  high_availability: true,
};

describe("deploy-kit generator", () => {
  it("sanitizes hospital names into safe RFC-1123 host slugs", () => {
    expect(sanitizeHostSlug("  Apollo Care & Research (South)  ")).toBe(
      "apollo-care-research-south",
    );
    expect(sanitizeHostSlug("!!!")).toBe("hospital");
    const slug = sanitizeHostSlug(`${"a".repeat(39)} hospital campus`);
    expect(slug).toBe("a".repeat(39));
    expect(slug.endsWith("-")).toBe(false);
  });

  it("generates a zero-secret standalone .env matching deploy/onprem/.env.example", () => {
    const kit = buildDeployKit({
      mode: "standalone",
      facilityName: "City Clinic",
      scale: { ...BASE_SCALE, campuses: 1, total_beds: 25, high_availability: false },
      includeStalwartMail: true,
    });
    expect(kit.filename).toBe("medbrains-standalone.env");
    expect(kit.content).toContain("POSTGRES_PASSWORD=\n");
    expect(kit.content).toContain("WEB_DIST=../../apps/web/dist");
    expect(kit.content).toContain("deploy/mail/docker-compose.yml");
  });

  it("generates a scalable Helm values.yaml with HPA replicas and existingSecret", () => {
    const kit = buildDeployKit({
      mode: "scalable_cluster",
      facilityName: "Metro Multi-Specialty",
      scale: BASE_SCALE,
      includeStalwartMail: false,
    });
    expect(kit.filename).toBe("medbrains-helm-values.yaml");
    expect(kit.content).toContain("replicaCount: 3");
    expect(kit.content).toContain("minReplicas: 3");
    expect(kit.content).toContain("maxReplicas: 8");
    expect(kit.content).toContain("host: hims.metro-multi-specialty.org");
    expect(kit.content).toContain('existingSecret: "medbrains-db-secret"');
    expect(kit.content).not.toContain("Stalwart");
  });

  it("downloads text files safely and revokes the object URL", () => {
    const createSpy = vi.fn(() => "blob:mock");
    const revokeSpy = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { value: createSpy, configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: revokeSpy, configurable: true });
    expect(downloadTextFile("test.env", "POSTGRES_DB=medbrains\n")).toBe(true);
    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(revokeSpy).toHaveBeenCalledWith("blob:mock");
  });
});
