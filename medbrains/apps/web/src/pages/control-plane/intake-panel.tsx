/** Preliminary hospital discovery form and deterministic blueprint summary (CP-1d). */
import { zodResolver } from "@hookform/resolvers/zod";
import { Group, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import type { IntakeEvaluationResponse, IntakeProfile } from "@medbrains/api/modules/control-plane";
import { type ControlPlaneIntakeFormValues, controlPlaneIntakeSchema } from "@medbrains/schemas";
import { useHasPermission } from "@medbrains/stores";
import { P } from "@medbrains/types";
import { IconBuildingHospital, IconCpu } from "@tabler/icons-react";
import type { RefObject } from "react";
import { type Control, Controller, type FieldErrors, useForm } from "react-hook-form";
import { Alert, Badge, Button, Card, Checkbox, Input, NumberField, Select } from "@/components/ui";
import { useEvaluateIntakeMutation } from "./control-plane.queries";
import { IntakeTopologyPicker } from "./deployment-topology-card";

const SUBSTRATE_OPTIONS = [
  { value: "cloud_aws", label: "AWS Managed Silo" },
  { value: "cloud_azure", label: "Azure Managed Silo" },
  { value: "cloud_gcp", label: "GCP Managed Silo" },
  { value: "on_prem_vm", label: "On-premise VM (Proxmox / VMware)" },
  { value: "bare_metal", label: "Bare-metal hospital server" },
  { value: "sovereign_air_gap", label: "Sovereign air-gapped appliance" },
] as const;

const CAPABILITY_TOGGLES = [
  ["has_inhouse_pharmacy", "In-house pharmacy"],
  ["has_inhouse_lab", "In-house laboratory"],
  ["has_radiology_pacs", "Radiology & PACS"],
  ["dispenses_controlled_drugs", "Controlled drugs register"],
  ["seeks_hospital_accreditation", "Accreditation track"],
  ["has_24x7_emergency", "24x7 emergency department"],
] as const;

export const DEFAULT_VALUES: ControlPlaneIntakeFormValues = {
  facility_name: "",
  country_code: "IN",
  campuses: 1,
  total_beds: 100,
  icu_beds: 12,
  ot_rooms: 3,
  clinical_seats: 160,
  substrate: "bare_metal",
  dispenses_controlled_drugs: true,
  offers_ultrasound_or_prenatal: true,
  operates_blood_bank: false,
  national_health_exchange: true,
  seeks_hospital_accreditation: true,
  has_24x7_emergency: true,
  has_inhouse_lab: true,
  has_inhouse_pharmacy: true,
  has_radiology_pacs: true,
  has_lis_analyzers: false,
  needs_legacy_migration: false,
  handheld_scanners: 6,
};

/** Maps validated form values into the backend `IntakeProfile` wire contract. */
export function toIntakeProfile(v: ControlPlaneIntakeFormValues): IntakeProfile {
  return {
    facility_name: v.facility_name,
    country_code: v.country_code,
    campuses: v.campuses,
    total_beds: v.total_beds,
    icu_beds: v.icu_beds,
    ot_rooms: v.ot_rooms,
    clinical_seats: v.clinical_seats,
    substrate: v.substrate,
    regulatory: {
      dispenses_controlled_drugs: v.dispenses_controlled_drugs,
      offers_ultrasound_or_prenatal: v.offers_ultrasound_or_prenatal,
      operates_blood_bank: v.operates_blood_bank,
      national_health_exchange: v.national_health_exchange,
      seeks_hospital_accreditation: v.seeks_hospital_accreditation,
      has_24x7_emergency: v.has_24x7_emergency,
    },
    has_inhouse_lab: v.has_inhouse_lab,
    has_inhouse_pharmacy: v.has_inhouse_pharmacy,
    has_radiology_pacs: v.has_radiology_pacs,
    has_lis_analyzers: v.has_lis_analyzers,
    needs_legacy_migration: v.needs_legacy_migration,
    handheld_scanners: v.handheld_scanners,
    extra_bricks: [],
  };
}

const NUMERIC_DISCOVERY_FIELDS = [
  { name: "campuses", label: "Campuses", min: 1, max: 250 },
  { name: "total_beds", label: "Total IPD beds", min: 0, max: 10_000 },
  { name: "icu_beds", label: "ICU beds", min: 0, max: 10_000 },
  { name: "ot_rooms", label: "OT rooms", min: 0, max: 200 },
  { name: "clinical_seats", label: "Clinical staff seats", min: 1, max: 50_000 },
  { name: "handheld_scanners", label: "Handheld scanners", min: 0, max: 5_000 },
] as const;

/** Renders the numeric, text, and select inputs for preliminary hospital discovery. */
function IntakeCoreFields({
  control,
  errors,
}: {
  control: Control<ControlPlaneIntakeFormValues>;
  errors: FieldErrors<ControlPlaneIntakeFormValues>;
}) {
  return (
    <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
      <Controller
        name="facility_name"
        control={control}
        render={({ field }) => (
          <Input
            label="Facility name"
            placeholder="City General Hospital"
            error={errors.facility_name?.message}
            {...field}
          />
        )}
      />
      <Controller
        name="country_code"
        control={control}
        render={({ field }) => (
          <Input
            label="Country code (ISO-2)"
            placeholder="IN"
            error={errors.country_code?.message}
            {...field}
          />
        )}
      />
      <Controller
        name="substrate"
        control={control}
        render={({ field }) => (
          <Select
            label="Hosting substrate"
            data={[...SUBSTRATE_OPTIONS]}
            value={field.value}
            onChange={(val) => {
              if (val) field.onChange(val);
            }}
          />
        )}
      />
      {NUMERIC_DISCOVERY_FIELDS.map(({ name, label, min, max }) => (
        <Controller
          key={name}
          name={name}
          control={control}
          render={({ field }) => (
            <NumberField
              label={label}
              min={min}
              max={max}
              value={Number.isNaN(field.value) ? "" : field.value}
              onChange={(v) => field.onChange(v === "" ? Number.NaN : Number(v))}
              error={errors[name]?.message}
            />
          )}
        />
      ))}
    </SimpleGrid>
  );
}

/** Renders the generated edition, hardware BOM, bricks, and deployment advisories. */
function BlueprintSummaryCard({ evaluation }: { evaluation: IntakeEvaluationResponse | null }) {
  return (
    <Card padding="md" withBorder data-testid="control-plane-blueprint">
      <Stack gap="sm">
        <Group gap="xs">
          <IconCpu size={20} />
          <Title order={4}>Recommended setup blueprint</Title>
        </Group>
        {!evaluation ? (
          <Text size="sm" c="dimmed">
            Submit preliminary discovery answers to calculate the recommended edition,
            dependency-closed bricks, compliance tracks, and hardware bill of materials.
          </Text>
        ) : (
          <Stack gap="sm">
            <Group gap="xs">
              <Badge tone="accent">{evaluation.blueprint.edition}</Badge>
              <Badge tone="info">{evaluation.blueprint.substrate}</Badge>
            </Group>
            <Text size="sm">
              Hardware BOM: {evaluation.blueprint.hardware.main_servers} main server(s),{" "}
              {evaluation.blueprint.hardware.ha_standby_nodes} HA standby,{" "}
              {evaluation.blueprint.hardware.critical_manual_workstations} manual-update OT/ICU
              workstations, {evaluation.blueprint.hardware.handheld_scanners} scanners.
            </Text>
            <Group gap="xs">
              {evaluation.blueprint.bricks.map((brick) => (
                <Badge key={brick} tone="neutral">
                  {brick}
                </Badge>
              ))}
            </Group>
            {evaluation.blueprint.advisories.length > 0 && (
              <Alert tone="warning" title="Deployment advisories">
                {evaluation.blueprint.advisories.join(" ")}
              </Alert>
            )}
          </Stack>
        )}
      </Stack>
    </Card>
  );
}

interface IntakePanelProps {
  evaluation: IntakeEvaluationResponse | null;
  initialValues?: ControlPlaneIntakeFormValues;
  getValuesRef?: RefObject<(() => ControlPlaneIntakeFormValues) | null>;
  onEvaluated: (result: IntakeEvaluationResponse) => void;
}

/** Captures preliminary discovery answers and renders the generated setup blueprint. */
export function IntakePanel({
  evaluation,
  initialValues = DEFAULT_VALUES,
  getValuesRef,
  onEvaluated,
}: IntakePanelProps) {
  const canEvaluate = useHasPermission(P.CONTROL_PLANE.INTAKE_EVALUATE);
  const evaluateMutation = useEvaluateIntakeMutation();
  const {
    control,
    getValues,
    setValue,
    handleSubmit,
    formState: { errors },
  } = useForm<ControlPlaneIntakeFormValues>({
    resolver: zodResolver(controlPlaneIntakeSchema),
    defaultValues: initialValues,
  });
  if (getValuesRef) getValuesRef.current = getValues;

  const submitForm = handleSubmit((values) => {
    evaluateMutation.mutate(toIntakeProfile(values), { onSuccess: onEvaluated });
  });

  return [
    <IntakeTopologyPicker
      key="topology"
      control={control}
      setValue={setValue}
      initialValues={initialValues}
    />,
    <SimpleGrid key="grid" cols={{ base: 1, lg: 2 }} spacing="md" mt="md">
      <Card padding="md" withBorder>
        <form onSubmit={(e) => void submitForm(e)}>
          <Stack gap="sm">
            <Group gap="xs">
              <IconBuildingHospital size={20} />
              <Title order={4}>Preliminary hospital discovery</Title>
            </Group>
            <IntakeCoreFields control={control} errors={errors} />
            <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs">
              {CAPABILITY_TOGGLES.map(([key, label]) => (
                <Controller
                  key={key}
                  name={key}
                  control={control}
                  render={({ field }) => (
                    <Checkbox
                      label={label}
                      checked={field.value}
                      onChange={(e) => field.onChange(e.currentTarget.checked)}
                    />
                  )}
                />
              ))}
            </SimpleGrid>
            {evaluateMutation.isError && (
              <Alert tone="danger" title="Intake evaluation failed">
                {evaluateMutation.error instanceof Error
                  ? evaluateMutation.error.message
                  : "Check the facility details and try again."}
              </Alert>
            )}
            <Group justify="flex-end">
              <Button
                type="submit"
                tone="primary"
                loading={evaluateMutation.isPending}
                disabled={!canEvaluate}
              >
                Generate blueprint & SOPs
              </Button>
            </Group>
          </Stack>
        </form>
      </Card>
      <BlueprintSummaryCard evaluation={evaluation} />
    </SimpleGrid>,
  ];
}
