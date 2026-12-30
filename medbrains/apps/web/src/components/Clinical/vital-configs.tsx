import type { LocaleConfig } from "@medbrains/types";
import {
  IconDroplet,
  IconHeartRateMonitor,
  IconLungs,
  IconRuler2,
  IconRulerMeasure,
  IconScale,
  IconTemperature,
} from "@tabler/icons-react";
import { getHeightConfig, getTemperatureConfig, getWeightConfig } from "@/lib/vital-units";
import { ADULT_VITAL_BANDS } from "@/pages/opd/vitals-thresholds";
import type { VitalConfig } from "./VitalMetricCard";

type UnitCfg = Pick<LocaleConfig, "temperature_unit" | "weight_unit" | "height_unit">;

/** Primary cardiopulmonary & temperature vital configurations (with quick temp presets). */
function primaryVitalConfigs(locale: UnitCfg): VitalConfig[] {
  const tempCfg = getTemperatureConfig(locale.temperature_unit);
  const tempPresets =
    locale.temperature_unit === "celsius" ? [37.0, 38.0, 39.0] : [98.6, 100.4, 102.0];
  return [
    {
      key: "pulse",
      labelKey: "vitals.pulse",
      unit: "bpm",
      icon: <IconHeartRateMonitor size={16} />,
      min: 20,
      max: 250,
      step: 1,
      precision: 0,
      ranges: { ...ADULT_VITAL_BANDS.pulse, critical: [0, 300] },
    },
    {
      key: "temperature",
      labelKey: "vitals.temperature",
      unit: tempCfg.unit,
      icon: <IconTemperature size={16} />,
      min: tempCfg.min,
      max: tempCfg.max,
      step: tempCfg.step,
      precision: tempCfg.precision,
      ranges: {
        normal: tempCfg.normalRange,
        borderline: tempCfg.borderlineRange,
        critical: [0, 200],
      },
      presets: tempPresets,
    },
    {
      key: "spo2",
      labelKey: "vitals.spo2",
      unit: "%",
      icon: <IconDroplet size={16} />,
      min: 50,
      max: 100,
      step: 1,
      precision: 0,
      ranges: { ...ADULT_VITAL_BANDS.spo2, critical: [0, 100] },
    },
    {
      key: "respiratory_rate",
      labelKey: "vitals.respiratoryRate",
      unit: "/min",
      icon: <IconLungs size={16} />,
      min: 4,
      max: 60,
      step: 1,
      precision: 0,
      ranges: { ...ADULT_VITAL_BANDS.respiratory_rate, critical: [0, 60] },
    },
  ];
}

/** Anthropometric vital configurations (weight, height, pediatric head circumference). */
function anthroVitalConfigs(locale: UnitCfg): VitalConfig[] {
  const weightCfg = getWeightConfig(locale.weight_unit);
  const heightCfg = getHeightConfig(locale.height_unit);
  return [
    {
      key: "weight",
      labelKey: "vitals.weight",
      unit: weightCfg.unit,
      icon: <IconScale size={16} />,
      min: weightCfg.min,
      max: weightCfg.max,
      step: weightCfg.step,
      precision: weightCfg.precision,
      ranges: {
        normal: weightCfg.normalRange,
        borderline: weightCfg.borderlineRange,
        critical: [0, 9999],
      },
    },
    {
      key: "height",
      labelKey: "vitals.height",
      unit: heightCfg.unit,
      icon: <IconRuler2 size={16} />,
      min: heightCfg.min,
      max: heightCfg.max,
      step: heightCfg.step,
      precision: heightCfg.precision,
      ranges: {
        normal: heightCfg.normalRange,
        borderline: heightCfg.borderlineRange,
        critical: [0, 9999],
      },
    },
    {
      key: "head_circumference",
      labelKey: "vitals.headCircumference",
      unit: "cm",
      icon: <IconRulerMeasure size={16} />,
      min: 20,
      max: 70,
      step: 0.1,
      precision: 1,
      ranges: { normal: [0, 999], borderline: [0, 999], critical: [0, 999] },
    },
  ];
}

/** Builds locale-aware vital card configurations (including quick temperature presets). */
export function buildVitalConfigs(locale: UnitCfg): VitalConfig[] {
  return [...primaryVitalConfigs(locale), ...anthroVitalConfigs(locale)];
}
