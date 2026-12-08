/** Tests for Standalone Single Server vs Scalable Cluster (Kubernetes / Docker) picker (CP-2d). */
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/test-utils";
import {
  alignSubstrateForMode,
  type DeploymentMode,
  recommendDeploymentMode,
} from "./deployment-topology";
import { DeploymentTopologyCard } from "./deployment-topology-card";

/** Stateful test harness wrapping DeploymentTopologyCard for interactive mode switching. */
function Harness({ initial }: { initial: DeploymentMode }) {
  const [mode, setMode] = useState<DeploymentMode>(initial);
  return (
    <DeploymentTopologyCard mode={mode} recommendedMode="scalable_cluster" onSelectMode={setMode} />
  );
}

describe("DeploymentTopologyCard", () => {
  it("recommends standalone for small clinics and scalable cluster for 100+ beds, ER, or multi-campus", () => {
    expect(
      recommendDeploymentMode({ campuses: 1, total_beds: 25, has_24x7_emergency: false }),
    ).toBe("standalone");
    expect(
      recommendDeploymentMode({ campuses: 1, total_beds: 120, has_24x7_emergency: false }),
    ).toBe("scalable_cluster");
    expect(
      recommendDeploymentMode({ campuses: 2, total_beds: 40, has_24x7_emergency: false }),
    ).toBe("scalable_cluster");
    expect(recommendDeploymentMode({ campuses: 1, total_beds: 30, has_24x7_emergency: true })).toBe(
      "scalable_cluster",
    );
    expect(alignSubstrateForMode("standalone", "cloud_aws")).toBe("bare_metal");
    expect(alignSubstrateForMode("standalone", "sovereign_air_gap")).toBe("sovereign_air_gap");
    expect(alignSubstrateForMode("scalable_cluster", "bare_metal")).toBe("cloud_aws");
    expect(alignSubstrateForMode("scalable_cluster", "cloud_gcp")).toBe("cloud_gcp");
  });

  it("switches between standalone single server and scalable Kubernetes/Docker cluster commands", async () => {
    const user = userEvent.setup();
    render(<Harness initial="standalone" />);

    expect(screen.getByTestId("deployment-launch-commands")).toHaveTextContent(
      "deploy/standalone/install.sh",
    );
    expect(screen.getByTestId("deployment-launch-commands")).toHaveTextContent(
      "deploy/onprem/docker-compose.yml",
    );

    await user.click(
      screen.getByRole("button", { name: /select scalable cluster \(kubernetes \/ docker\)/i }),
    );
    expect(screen.getByTestId("deployment-launch-commands")).toHaveTextContent(
      "helm upgrade --install medbrains deploy/helm/medbrains-server",
    );
    expect(screen.getByTestId("deployment-launch-commands")).toHaveTextContent(
      "deploy/standalone/docker-compose.prod.yml",
    );

    const writeText = vi
      .fn()
      .mockRejectedValueOnce(new Error("denied"))
      .mockResolvedValueOnce(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const copyButtons = screen.getAllByRole("button", { name: /^copy$/i });
    await user.click(copyButtons[0]);
    expect(await screen.findByText(/clipboard unavailable/i)).toBeInTheDocument();
    await user.click(copyButtons[0]);
    expect(await screen.findByText("Copied")).toBeInTheDocument();
  });
});
