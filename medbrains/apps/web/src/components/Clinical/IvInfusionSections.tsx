import { Group, SimpleGrid, Stack, Text } from "@mantine/core";
import { IconAlertTriangle, IconCopy, IconShieldCheck } from "@tabler/icons-react";
import { type Control, Controller } from "react-hook-form";
import { Alert, Badge, Button, Card, NumberField, Select } from "@/components/ui";
import type { GravityInfusionResult, WeightBasedInfusionResult } from "./iv-infusion-calculator";

export type CalcMode = "weight_based" | "gravity";

export interface InfusionFormValues {
  mode: CalcMode;
  preset: string;
  doseMcgPerKgMin: number;
  weightKg: number;
  drugAmountMg: number;
  bagVolumeMl: number;
  volumeMl: number;
  durationMinutes: number;
  dropFactorGttPerMl: string;
}

export const HIGH_ALERT_PRESETS: Record<
  string,
  { label: string; mg: number; ml: number; dose: number }
> = {
  norepinephrine: { label: "Norepinephrine (4 mg / 250 mL)", mg: 4, ml: 250, dose: 0.1 },
  dopamine: { label: "Dopamine (400 mg / 250 mL)", mg: 400, ml: 250, dose: 5 },
  dobutamine: { label: "Dobutamine (250 mg / 250 mL)", mg: 250, ml: 250, dose: 5 },
  nitroglycerin: { label: "Nitroglycerin (50 mg / 250 mL)", mg: 50, ml: 250, dose: 0.5 },
  custom: { label: "Custom concentration", mg: 100, ml: 250, dose: 2 },
};

const DROP_FACTORS = [
  { value: "10", label: "10 gtt/mL (Macro)" },
  { value: "15", label: "15 gtt/mL (Macro)" },
  { value: "20", label: "20 gtt/mL (Standard Macro)" },
  { value: "60", label: "60 gtt/mL (Microdrip / Pediatric)" },
];

/** Renders computed weight-based infusion metrics and ISMP high-alert guardrail. */
function WeightBasedSummary({
  result,
  onCopy,
  onInsert,
}: {
  result: WeightBasedInfusionResult;
  onCopy: (s: string) => void;
  onInsert?: (s: string) => void;
}) {
  const mgHr = Math.round(((result.doseMcgPerMin * 60) / 1000) * 100) / 100;
  const summary = `Pump ${result.mlPerHour} mL/hr (${result.doseMcgPerMin} mcg/min · ${mgHr} mg/hr · conc ${result.concentrationMcgPerMl} mcg/mL)`;

  return (
    <Card withBorder padding="sm">
      <Stack gap="xs">
        <Group justify="space-between" wrap="wrap" gap="xs">
          <Badge tone="danger" leftSection={<IconShieldCheck size={16} />}>
            ISMP High-Alert — Independent Double-Check Required
          </Badge>
          <Badge tone="primary" size="lg">
            Pump: {result.mlPerHour} mL/hr
          </Badge>
        </Group>
        <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="xs">
          <Text size="xs">Concentration: {result.concentrationMcgPerMl} mcg/mL</Text>
          <Text size="xs">Dose rate: {result.doseMcgPerMin} mcg/min</Text>
          <Text size="xs">Hourly mass: {mgHr} mg/hr</Text>
        </SimpleGrid>
        {result.highAlertWarning && (
          <Alert
            tone="danger"
            title="High pump rate guardrail"
            icon={<IconAlertTriangle size={16} />}
          >
            {result.highAlertWarning}
          </Alert>
        )}
        <Group justify="flex-end" gap="xs">
          <Button
            size="xs"
            tone="secondary"
            leftSection={<IconCopy size={16} />}
            onClick={() => onCopy(summary)}
          >
            Copy rate
          </Button>
          {onInsert && (
            <Button size="xs" tone="primary" onClick={() => onInsert(summary)}>
              Insert
            </Button>
          )}
        </Group>
      </Stack>
    </Card>
  );
}

/** Renders weight-based high-alert infusion fields and ISMP double-check summary. */
export function WeightBasedSection({
  control,
  preset,
  onPreset,
  result,
  onCopy,
  onInsert,
}: {
  control: Control<InfusionFormValues>;
  preset: string;
  onPreset: (k: string | null) => void;
  result: WeightBasedInfusionResult | null;
  onCopy: (s: string) => void;
  onInsert?: (s: string) => void;
}) {
  return (
    <Stack gap="xs">
      <Select
        label="High-alert drug dilution preset"
        value={preset}
        onChange={onPreset}
        data={Object.entries(HIGH_ALERT_PRESETS).map(([value, p]) => ({ value, label: p.label }))}
      />
      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs">
        <Controller
          control={control}
          name="doseMcgPerKgMin"
          render={({ field }) => (
            <NumberField
              label="Ordered dose (mcg/kg/min)"
              min={0}
              decimalScale={3}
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
              label="Patient weight (kg)"
              min={0}
              decimalScale={1}
              value={field.value}
              onChange={(v) => field.onChange(typeof v === "number" ? v : 0)}
            />
          )}
        />
        <Controller
          control={control}
          name="drugAmountMg"
          render={({ field }) => (
            <NumberField
              label="Drug in bag (mg)"
              min={0}
              decimalScale={2}
              value={field.value}
              onChange={(v) => field.onChange(typeof v === "number" ? v : 0)}
            />
          )}
        />
        <Controller
          control={control}
          name="bagVolumeMl"
          render={({ field }) => (
            <NumberField
              label="Diluent bag volume (mL)"
              min={0}
              decimalScale={1}
              value={field.value}
              onChange={(v) => field.onChange(typeof v === "number" ? v : 0)}
            />
          )}
        />
      </SimpleGrid>
      {result && <WeightBasedSummary result={result} onCopy={onCopy} onInsert={onInsert} />}
    </Stack>
  );
}

/** Renders volume/duration gravity drip inputs and computed mL/hr + gtt/min badges. */
export function GravityDripSection({
  control,
  result,
  onCopy,
}: {
  control: Control<InfusionFormValues>;
  result: GravityInfusionResult | null;
  onCopy: (s: string) => void;
}) {
  return (
    <Stack gap="xs">
      <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="xs">
        <Controller
          control={control}
          name="volumeMl"
          render={({ field }) => (
            <NumberField
              label="Volume (mL)"
              min={0}
              value={field.value}
              onChange={(v) => field.onChange(typeof v === "number" ? v : 0)}
            />
          )}
        />
        <Controller
          control={control}
          name="durationMinutes"
          render={({ field }) => (
            <NumberField
              label="Duration (minutes)"
              min={1}
              value={field.value}
              onChange={(v) => field.onChange(typeof v === "number" ? v : 0)}
            />
          )}
        />
        <Controller
          control={control}
          name="dropFactorGttPerMl"
          render={({ field }) => (
            <Select
              label="Tubing drop factor"
              data={DROP_FACTORS}
              value={field.value}
              onChange={(v) => field.onChange(v ?? "20")}
            />
          )}
        />
      </SimpleGrid>
      {result && (
        <Card withBorder padding="sm">
          <Group justify="space-between" wrap="wrap" gap="xs">
            <Group gap="xs">
              <Badge tone="primary" size="lg">
                Pump: {result.mlPerHour} mL/hr
              </Badge>
              <Badge tone="info" size="lg">
                Gravity: {result.dropsPerMinute} gtt/min
              </Badge>
            </Group>
            <Button
              size="xs"
              tone="secondary"
              leftSection={<IconCopy size={16} />}
              onClick={() =>
                onCopy(`Infusion ${result.mlPerHour} mL/hr (${result.dropsPerMinute} gtt/min)`)
              }
            >
              Copy rate
            </Button>
          </Group>
        </Card>
      )}
    </Stack>
  );
}
