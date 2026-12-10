import { Stack } from "@mantine/core";
import { useMemo } from "react";
import { Controller, useForm } from "react-hook-form";
import { Modal, SegmentedControl, toast } from "@/components/ui";
import {
  type CalcMode,
  GravityDripSection,
  HIGH_ALERT_PRESETS,
  type InfusionFormValues,
  WeightBasedSection,
} from "./IvInfusionSections";
import { computeGravityInfusion, computeWeightBasedInfusion } from "./iv-infusion-calculator";

interface Props {
  opened: boolean;
  onClose: () => void;
  defaultWeightKg?: number;
  onInsertRate?: (summary: string) => void;
}

/** Builds initial RHF values for the high-alert IV infusion calculator. */
function defaultInfusionValues(weightKg: number): InfusionFormValues {
  return {
    mode: "weight_based",
    preset: "norepinephrine",
    doseMcgPerKgMin: 0.1,
    weightKg,
    drugAmountMg: 4,
    bagVolumeMl: 250,
    volumeMl: 500,
    durationMinutes: 240,
    dropFactorGttPerMl: "20",
  };
}

/**
 * Bedside High-Alert IV Infusion & Gravity Drip Calculator modal (`MB-282`).
 * Supports weight-based mcg/kg/min, mg/hr, pump mL/hr, gravity gtt/min, and ISMP double-check badge.
 */
export function IvInfusionCalculatorModal({
  opened,
  onClose,
  defaultWeightKg = 70,
  onInsertRate,
}: Props) {
  const { control, watch, setValue } = useForm<InfusionFormValues>({
    defaultValues: defaultInfusionValues(defaultWeightKg),
  });

  const v = watch();
  const weightResult = useMemo(
    () =>
      computeWeightBasedInfusion({
        doseMcgPerKgMin: Number(v.doseMcgPerKgMin),
        weightKg: Number(v.weightKg),
        drugAmountMg: Number(v.drugAmountMg),
        bagVolumeMl: Number(v.bagVolumeMl),
      }),
    [v.doseMcgPerKgMin, v.weightKg, v.drugAmountMg, v.bagVolumeMl],
  );
  const gravityResult = useMemo(
    () =>
      computeGravityInfusion({
        volumeMl: Number(v.volumeMl),
        durationMinutes: Number(v.durationMinutes),
        dropFactorGttPerMl: Number(v.dropFactorGttPerMl),
      }),
    [v.volumeMl, v.durationMinutes, v.dropFactorGttPerMl],
  );

  /** Applies standard high-alert vasopressor concentration and starting dose presets. */
  const handlePreset = (key: string | null) => {
    const k = key ?? "custom";
    setValue("preset", k);
    const p = HIGH_ALERT_PRESETS[k];
    if (p && k !== "custom") {
      setValue("drugAmountMg", p.mg);
      setValue("bagVolumeMl", p.ml);
      setValue("doseMcgPerKgMin", p.dose);
    }
  };
  /** Copies the calculated infusion order text to the clipboard for MAR charting. */
  const handleCopy = (text: string) => {
    void navigator.clipboard?.writeText(text);
    toast.success("Infusion calculation copied.", { title: "Copied" });
  };

  return (
    <Modal opened={opened} onClose={onClose} title="High-Alert IV Infusion Calculator" size="lg">
      <Stack gap="sm">
        <Controller
          control={control}
          name="mode"
          render={({ field }) => (
            <SegmentedControl
              fullWidth
              value={field.value}
              onChange={(val) => field.onChange(val as CalcMode)}
              data={[
                { value: "weight_based", label: "Weight-Based (mcg/kg/min → mL/hr)" },
                { value: "gravity", label: "Volume / Gravity Drip (mL/hr & gtt/min)" },
              ]}
            />
          )}
        />
        {v.mode === "weight_based" ? (
          <WeightBasedSection
            control={control}
            preset={v.preset}
            onPreset={handlePreset}
            result={weightResult}
            onCopy={handleCopy}
            onInsert={onInsertRate}
          />
        ) : (
          <GravityDripSection control={control} result={gravityResult} onCopy={handleCopy} />
        )}
      </Stack>
    </Modal>
  );
}
