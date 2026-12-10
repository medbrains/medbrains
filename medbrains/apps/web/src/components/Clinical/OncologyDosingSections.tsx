import { Group, SimpleGrid, Stack, Text } from "@mantine/core";
import { IconAlertTriangle, IconCopy } from "@tabler/icons-react";
import { type Control, Controller } from "react-hook-form";
import { Alert, Badge, Button, Card, NumberField, SegmentedControl, toast } from "@/components/ui";
import type { BsaResult, CalvertResult } from "./oncology-dosing";

export interface OncologyFormValues {
  heightCm: number;
  weightKg: number;
  priorCycleWeightKg: number | string;
  ageYears: number;
  sex: "male" | "female";
  serumCreatinineMgDl: number;
  targetAuc: number;
  priorDoxorubicinMgM2: number;
  plannedDoxorubicinMgM2: number;
}

/** Anthropometry inputs (height, weight, prior cycle weight) for BSA & drift check. */
function OncologyAnthroFields({ control }: { control: Control<OncologyFormValues> }) {
  return (
    <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="xs">
      <Controller
        control={control}
        name="heightCm"
        render={({ field }) => (
          <NumberField
            label="Height (cm)"
            min={1}
            value={field.value}
            onChange={(v) => field.onChange(typeof v === "number" ? v : 0)}
          />
        )}
      />
      <Controller
        control={control}
        name="weightKg"
        render={({ field }) => (
          <NumberField
            label="Current weight (kg)"
            min={1}
            decimalScale={1}
            value={field.value}
            onChange={(v) => field.onChange(typeof v === "number" ? v : 0)}
          />
        )}
      />
      <Controller
        control={control}
        name="priorCycleWeightKg"
        render={({ field }) => (
          <NumberField
            label="Prior cycle weight (kg)"
            min={0}
            decimalScale={1}
            value={field.value}
            onChange={field.onChange}
          />
        )}
      />
    </SimpleGrid>
  );
}

/** Renal and target AUC inputs for Cockcroft-Gault CrCl & Calvert Carboplatin. */
function OncologyRenalFields({ control }: { control: Control<OncologyFormValues> }) {
  return (
    <SimpleGrid cols={{ base: 1, sm: 4 }} spacing="xs">
      <Controller
        control={control}
        name="ageYears"
        render={({ field }) => (
          <NumberField
            label="Age (years)"
            min={1}
            max={120}
            value={field.value}
            onChange={(v) => field.onChange(typeof v === "number" ? v : 0)}
          />
        )}
      />
      <Controller
        control={control}
        name="sex"
        render={({ field }) => (
          <Stack gap={4}>
            <Text size="xs" fw={500}>
              Sex (CrCl)
            </Text>
            <SegmentedControl
              value={field.value}
              onChange={(v) => field.onChange(v as "male" | "female")}
              data={[
                { value: "female", label: "Female" },
                { value: "male", label: "Male" },
              ]}
            />
          </Stack>
        )}
      />
      <Controller
        control={control}
        name="serumCreatinineMgDl"
        render={({ field }) => (
          <NumberField
            label="Serum Cr (mg/dL)"
            min={0.1}
            decimalScale={2}
            value={field.value}
            onChange={(v) => field.onChange(typeof v === "number" ? v : 0)}
          />
        )}
      />
      <Controller
        control={control}
        name="targetAuc"
        render={({ field }) => (
          <NumberField
            label="Carboplatin Target AUC"
            min={1}
            max={8}
            decimalScale={1}
            value={field.value}
            onChange={(v) => field.onChange(typeof v === "number" ? v : 0)}
          />
        )}
      />
    </SimpleGrid>
  );
}

/** Anthropometry and renal function inputs for BSA & Cockcroft-Gault CrCl. */
export function OncologyAnthroRenalFields({ control }: { control: Control<OncologyFormValues> }) {
  return (
    <Stack gap="xs">
      <OncologyAnthroFields control={control} />
      <OncologyRenalFields control={control} />
    </Stack>
  );
}

/** Anthracycline lifetime cumulative exposure input fields. */
export function OncologyAnthracyclineFields({ control }: { control: Control<OncologyFormValues> }) {
  return (
    <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs">
      <Controller
        control={control}
        name="priorDoxorubicinMgM2"
        render={({ field }) => (
          <NumberField
            label="Prior lifetime Doxorubicin (mg/m²)"
            min={0}
            value={field.value}
            onChange={(v) => field.onChange(typeof v === "number" ? v : 0)}
          />
        )}
      />
      <Controller
        control={control}
        name="plannedDoxorubicinMgM2"
        render={({ field }) => (
          <NumberField
            label="Planned cycle Doxorubicin (mg/m²)"
            min={0}
            value={field.value}
            onChange={(v) => field.onChange(typeof v === "number" ? v : 0)}
          />
        )}
      />
    </SimpleGrid>
  );
}

/** Displays computed BSA, Cockcroft-Gault CrCl, Calvert Carboplatin dose, and safety alerts. */
export function OncologyResultsCard({
  bsa,
  crcl,
  calvert,
  anthraStatus,
  projectedDoxo,
}: {
  bsa: BsaResult | null;
  crcl: number | null;
  calvert: CalvertResult | null;
  anthraStatus: "ok" | "warning" | "hard_stop";
  projectedDoxo: number;
}) {
  const summary = [
    bsa ? `Mosteller BSA ${bsa.mostellerM2} m² (capped ${bsa.cappedM2} m²)` : "",
    crcl != null ? `Cockcroft-Gault CrCl ${crcl} mL/min` : "",
    calvert ? `Carboplatin ${calvert.doseMg} mg (GFR capped ${calvert.cappedGfrMlMin})` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Card withBorder padding="sm">
      <Stack gap="xs">
        <Group gap="xs" wrap="wrap">
          {bsa && (
            <>
              <Badge tone="primary" size="lg">
                Mosteller BSA: {bsa.mostellerM2} m²
              </Badge>
              <Badge tone="neutral">DuBois: {bsa.duboisM2} m²</Badge>
              <Badge tone="info">Capped: {bsa.cappedM2} m²</Badge>
            </>
          )}
          {crcl != null && <Badge tone="neutral">CrCl: {crcl} mL/min</Badge>}
          {calvert && (
            <Badge tone="accent" size="lg">
              Carboplatin: {calvert.doseMg} mg
            </Badge>
          )}
        </Group>

        {bsa?.weightDriftWarning && (
          <Alert
            tone="warning"
            title=">10% Weight drift detected"
            icon={<IconAlertTriangle size={16} />}
          >
            {bsa.weightDriftWarning}
          </Alert>
        )}
        {anthraStatus === "hard_stop" && (
          <Alert tone="danger" title="Anthracycline Lifetime Cardiotoxicity Hard Stop">
            Projected lifetime Doxorubicin exposure ({projectedDoxo} mg/m²) reaches or exceeds 550
            mg/m². Oncology consultant review and MUGA/ECHO clearance required.
          </Alert>
        )}
        {anthraStatus === "warning" && (
          <Alert tone="warning" title="Anthracycline Cumulative Warning">
            Projected lifetime Doxorubicin exposure ({projectedDoxo} mg/m²) reaches or exceeds 450
            mg/m². Assess cardiac LVEF before dosing.
          </Alert>
        )}

        <Group justify="flex-end">
          <Button
            size="xs"
            tone="secondary"
            leftSection={<IconCopy size={14} />}
            disabled={!summary}
            onClick={() => {
              void navigator.clipboard?.writeText(summary);
              toast.success("Oncology dosing summary copied.");
            }}
          >
            Copy calculation
          </Button>
        </Group>
      </Stack>
    </Card>
  );
}
