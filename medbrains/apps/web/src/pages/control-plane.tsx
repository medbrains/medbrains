/**
 * Control Plane Console (CP-1d): hospital discovery blueprints, verifiable go-live SOP DAGs,
 * 4-axis commercial pricing calculator, and post-quantum `.mblease` verifier.
 */
import { SimpleGrid, Stack, Tabs } from "@mantine/core";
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
  IconServer,
  IconShieldCheck,
  IconStethoscope,
} from "@tabler/icons-react";
import { useRef, useState } from "react";
import { PageHeader } from "@/components";
import { useRequirePermission } from "@/hooks/useRequirePermission";
import { AiCopilotBar } from "./control-plane/ai-copilot-bar";
import {
  useControlPlaneCapabilitiesQuery,
  useEvaluateIntakeMutation,
} from "./control-plane/control-plane.queries";
import { BrandingLogoCard, ClinicalSeedCard } from "./control-plane/his-setup-cards";
import { InfraComparePanel } from "./control-plane/infra-compare-panel";
import { DEFAULT_VALUES, IntakePanel, toIntakeProfile } from "./control-plane/intake-panel";
import { LeasePanel } from "./control-plane/lease-panel";
import { PricingPanel } from "./control-plane/pricing-panel";
import { ProvisioningStage } from "./control-plane/provisioning-stage";
import { SopPanel } from "./control-plane/sop-panel";
import { StaffQuickAddCard } from "./control-plane/staff-quick-add-card";
import { StalwartMailSetupCard } from "./control-plane/stalwart-mail-card";

/** Derives infrastructure sizing inputs from the latest hospital discovery draft. */
function toInfraScale(d: typeof DEFAULT_VALUES) {
  return {
    campuses: d.campuses,
    total_beds: d.total_beds,
    icu_beds: d.icu_beds,
    clinical_seats: d.clinical_seats,
    has_radiology_pacs: d.has_radiology_pacs,
    high_availability: d.has_24x7_emergency || d.total_beds >= 100,
  };
}

/** Control Plane Studio page for onboarding discovery, SOPs, quoting, and PQ leases. */
export function ControlPlanePage() {
  useRequirePermission(P.CONTROL_PLANE.STUDIO_VIEW);
  const canViewStudio = useHasPermission(P.CONTROL_PLANE.STUDIO_VIEW);
  const canEvaluate = useHasPermission(P.CONTROL_PLANE.INTAKE_EVALUATE);
  const { data: capabilities } = useControlPlaneCapabilitiesQuery(canViewStudio);
  const evaluateMutation = useEvaluateIntakeMutation();
  const [evaluation, setEvaluation] = useState<IntakeEvaluationResponse | null>(null);
  const [intakeDraft, setIntakeDraft] = useState(DEFAULT_VALUES);
  const [draftKey, setDraftKey] = useState(0);
  const getIntakeValuesRef = useRef<(() => typeof DEFAULT_VALUES) | null>(null);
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
          <Tabs.Tab value="infra" leftSection={<IconServer size={16} />}>
            Cloud & bare metal
          </Tabs.Tab>
          <Tabs.Tab value="his-setup" leftSection={<IconStethoscope size={16} />}>
            HIS setup
          </Tabs.Tab>
          <Tabs.Tab value="lease" leftSection={<IconShieldCheck size={16} />}>
            PQ lease verifier
          </Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="intake" pt="md">
          <Stack gap="md">
            <AiCopilotBar
              busy={evaluateMutation.isPending}
              canEvaluate={canEvaluate}
              onApplyProfile={(patch, autoRun) => {
                const live = getIntakeValuesRef.current?.() ?? intakeDraft;
                const merged = { ...live, ...patch };
                const next = {
                  ...merged,
                  facility_name: merged.facility_name.trim() || "MedBrains Hospital",
                  icu_beds: Math.min(merged.total_beds, merged.icu_beds),
                };
                setIntakeDraft(next);
                setDraftKey((k) => k + 1);
                if (autoRun) {
                  evaluateMutation.mutate(toIntakeProfile(next), { onSuccess: handleEvaluated });
                }
              }}
            />
            <IntakePanel
              key={draftKey}
              initialValues={intakeDraft}
              getValuesRef={getIntakeValuesRef}
              evaluation={evaluation}
              onEvaluated={handleEvaluated}
            />
          </Stack>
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
        <Tabs.Panel value="infra" pt="md">
          <InfraComparePanel
            key={draftKey}
            defaultScale={toInfraScale(intakeDraft)}
            getScale={() => toInfraScale(getIntakeValuesRef.current?.() ?? intakeDraft)}
            getFacilityName={() => (getIntakeValuesRef.current?.() ?? intakeDraft).facility_name}
          />
        </Tabs.Panel>
        <Tabs.Panel value="his-setup" pt="md">
          <Stack gap="md">
            <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md">
              <BrandingLogoCard
                key={evaluation?.blueprint.facility_name ?? "default"}
                defaultName={evaluation?.blueprint.facility_name ?? ""}
              />
              <ClinicalSeedCard bricks={evaluation?.blueprint.bricks ?? []} />
            </SimpleGrid>
            <StaffQuickAddCard />
            <StalwartMailSetupCard />
          </Stack>
        </Tabs.Panel>
        <Tabs.Panel value="lease" pt="md">
          <LeasePanel />
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );
}
