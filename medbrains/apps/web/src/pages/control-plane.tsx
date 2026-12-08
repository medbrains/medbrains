/**
 * Control Plane Console (CP-1d): hospital discovery blueprints, verifiable go-live SOP DAGs,
 * 4-axis commercial pricing calculator, and post-quantum `.mblease` verifier.
 */
import { Stack, Tabs } from "@mantine/core";
import type {
  GoLiveReadiness,
  IntakeEvaluationResponse,
  SopChecklist,
} from "@medbrains/api/modules/control-plane";
import { useHasPermission } from "@medbrains/stores";
import { P } from "@medbrains/types";
import {
  IconBuildingHospital,
  IconCalculator,
  IconChecklist,
  IconShieldCheck,
} from "@tabler/icons-react";
import { useState } from "react";
import { PageHeader } from "@/components";
import { useRequirePermission } from "@/hooks/useRequirePermission";
import { useControlPlaneCapabilitiesQuery } from "./control-plane/control-plane.queries";
import { IntakePanel } from "./control-plane/intake-panel";
import { LeasePanel } from "./control-plane/lease-panel";
import { PricingPanel } from "./control-plane/pricing-panel";
import { ProvisioningStage } from "./control-plane/provisioning-stage";
import { SopPanel } from "./control-plane/sop-panel";

/** Control Plane Studio page for onboarding discovery, SOPs, quoting, and PQ leases. */
export function ControlPlanePage() {
  useRequirePermission(P.CONTROL_PLANE.STUDIO_VIEW);
  const canViewStudio = useHasPermission(P.CONTROL_PLANE.STUDIO_VIEW);
  const { data: capabilities } = useControlPlaneCapabilitiesQuery(canViewStudio);
  const [evaluation, setEvaluation] = useState<IntakeEvaluationResponse | null>(null);
  const [checklist, setChecklist] = useState<SopChecklist | null>(null);
  const [readiness, setReadiness] = useState<GoLiveReadiness | null>(null);

  /** Syncs intake evaluation results into the go-live SOP checklist and readiness stage. */
  const handleEvaluated = (res: IntakeEvaluationResponse) => {
    setEvaluation(res);
    setChecklist(res.checklist);
    setReadiness(res.readiness);
  };

  return (
    <Stack gap="md">
      <PageHeader
        title="Control plane"
        subtitle={
          capabilities
            ? `API ${capabilities.api_version} · .mblease v${capabilities.lease_format_version} (${capabilities.hybrid_algorithms.join(" + ")})`
            : "Hospital onboarding blueprints, verifiable go-live SOP checklists, 4-axis quoting, and post-quantum leases"
        }
      />
      <Tabs defaultValue="intake">
        <Tabs.List>
          <Tabs.Tab value="intake" leftSection={<IconBuildingHospital size={16} />}>
            Intake & blueprint
          </Tabs.Tab>
          <Tabs.Tab value="sop" leftSection={<IconChecklist size={16} />}>
            Go-live SOPs
          </Tabs.Tab>
          <Tabs.Tab value="pricing" leftSection={<IconCalculator size={16} />}>
            Pricing quote
          </Tabs.Tab>
          <Tabs.Tab value="lease" leftSection={<IconShieldCheck size={16} />}>
            PQ lease verifier
          </Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="intake" pt="md">
          <IntakePanel evaluation={evaluation} onEvaluated={handleEvaluated} />
        </Tabs.Panel>
        <Tabs.Panel value="sop" pt="md">
          <Stack gap="md">
            {checklist && readiness && (
              <ProvisioningStage checklist={checklist} readiness={readiness} />
            )}
            <SopPanel
              checklist={checklist}
              readiness={readiness}
              onUpdated={(nextChecklist, nextReadiness) => {
                setChecklist(nextChecklist);
                setReadiness(nextReadiness);
              }}
            />
          </Stack>
        </Tabs.Panel>
        <Tabs.Panel value="pricing" pt="md">
          <PricingPanel defaultBricks={evaluation?.blueprint.bricks ?? []} />
        </Tabs.Panel>
        <Tabs.Panel value="lease" pt="md">
          <LeasePanel />
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );
}
