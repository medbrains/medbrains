import { Box, Group, SimpleGrid, Stack, Text } from "@mantine/core";
import { isHypertensiveCrisis } from "@medbrains/schemas";
import { useLocaleConfig } from "@medbrains/stores";
import type { CreateVitalRequest } from "@medbrains/types";
import {
  IconDroplet,
  IconHeartRateMonitor,
  IconLungs,
  IconRuler2,
  IconRulerMeasure,
  IconScale,
  IconTemperature,
} from "@tabler/icons-react";
import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Badge,
  type BadgeTone,
  Button,
  NumberField,
  SignatureHero,
  TextArea,
  ThemeIcon,
} from "@/components/ui";
import {
  getHeightConfig,
  getTemperatureConfig,
  getWeightConfig,
  heightToCm,
  weightToKg,
} from "@/lib/vital-units";
import {
  ADULT_VITAL_BANDS,
  bloodPressureGrade,
  gradeLabel,
  gradeTone,
  gradeVital,
  type VitalBands,
  type VitalGrade,
} from "@/pages/opd/vitals-thresholds";
import { BloodPressureInput } from "./BloodPressureInput";
import { useClinicalSetting } from "./useClinicalSetting";
import { useVitalRanges } from "./vital-ranges";
import styles from "./vitals-recorder.module.scss";

type RangeLevel = "normal" | "borderline" | "critical";

interface VitalConfig {
  key: string;
  labelKey: string;
  unit: string;
  icon: React.ReactNode;
  min: number;
  max: number;
  step: number;
  precision: number;
  ranges: VitalBands & { critical: readonly [number, number] };
}

/** The card's colour level for a grade: borderline for low/high, critical beyond. */
function gradeLevel(grade: VitalGrade): RangeLevel {
  if (grade === "normal") return "normal";
  return grade === "low" || grade === "high" ? "borderline" : "critical";
}

/** The card's colour level for a typed reading; none until something is typed. */
function getRangeLevel(config: VitalConfig, value: number | undefined): RangeLevel | null {
  return value === undefined ? null : gradeLevel(gradeVital(value, config.ranges));
}

/** The normal range as text ("12–20", "≥96"); empty when the vital has none. */
function getRangeLabel(config: VitalConfig): string {
  const { normal } = config.ranges;
  if (normal[0] === 0 && normal[1] >= 999) return "";
  return normal[1] === Number.POSITIVE_INFINITY ? `≥${normal[0]}` : `${normal[0]}–${normal[1]}`;
}

/** The reading's grade in words and its tone, by the rule the doctor's view uses. */
function getRangeStatus(
  config: VitalConfig,
  value: number | undefined,
): { label: string; color: BadgeTone } | null {
  if (value === undefined) return null;
  const grade = gradeVital(value, config.ranges);
  return { label: gradeLabel(grade), color: grade === "normal" ? "success" : gradeTone(grade) };
}

function computeBmi(weightKg: number | undefined, heightCm: number | undefined): number | null {
  if (!weightKg || !heightCm || heightCm <= 0) return null;
  const heightM = heightCm / 100;
  return weightKg / (heightM * heightM);
}

function getBmiCategory(bmi: number): { labelKey: string; color: BadgeTone } {
  if (bmi < 18.5) return { labelKey: "vitals.underweight", color: "warning" };
  if (bmi < 25) return { labelKey: "vitals.normal", color: "success" };
  if (bmi < 30) return { labelKey: "vitals.overweight", color: "warning" };
  return { labelKey: "vitals.obese", color: "danger" };
}

/** The BP grade once both numbers are in: half a reading is not yet a reading. */
function completeBloodPressureGrade(systolic?: number, diastolic?: number): VitalGrade | null {
  if (systolic === undefined || diastolic === undefined) return null;
  return bloodPressureGrade(systolic, diastolic);
}

function computeMap(systolic: number | undefined, diastolic: number | undefined): number | null {
  if (!systolic || !diastolic) return null;
  return Math.round((systolic + 2 * diastolic) / 3);
}

interface VitalsRecorderProps {
  onSubmit?: (data: CreateVitalRequest) => void;
  onChange?: (data: CreateVitalRequest, valid: boolean) => void;
  isSubmitting?: boolean;
  onCancel?: () => void;
  showActions?: boolean;
  showNotes?: boolean;
}

type VitalValues = Record<string, number | undefined>;

export function VitalsRecorder({
  onSubmit,
  onChange,
  isSubmitting,
  onCancel,
  showActions = true,
  showNotes = true,
}: VitalsRecorderProps) {
  const { t } = useTranslation("clinical");
  const localeConfig = useLocaleConfig();
  const [values, setValues] = useState<VitalValues>({});
  const [notes, setNotes] = useState("");
  const [showBpErrors, setShowBpErrors] = useState(false);
  const idBase = useId();

  // Load hospital-configurable vital fields (if customized in settings)
  const vitalParameters = useClinicalSetting("vital_parameters");
  const enabledVitals = useMemo(() => {
    if (Array.isArray(vitalParameters)) return new Set(vitalParameters as string[]);
    return null; // null = show all defaults
  }, [vitalParameters]);

  // Build vital configs dynamically based on locale
  const vitalConfigs = useMemo((): VitalConfig[] => {
    const tempCfg = getTemperatureConfig(localeConfig.temperature_unit);
    const weightCfg = getWeightConfig(localeConfig.weight_unit);
    const heightCfg = getHeightConfig(localeConfig.height_unit);

    return [
      {
        key: "temperature",
        labelKey: "vitals.temperature",
        unit: tempCfg.unit,
        icon: <IconTemperature size={18} />,
        min: tempCfg.min,
        max: tempCfg.max,
        step: tempCfg.step,
        precision: tempCfg.precision,
        ranges: {
          normal: tempCfg.normalRange,
          borderline: tempCfg.borderlineRange,
          critical: [0, 200],
        },
      },
      {
        key: "pulse",
        labelKey: "vitals.pulse",
        unit: "bpm",
        icon: <IconHeartRateMonitor size={18} />,
        min: 20,
        max: 250,
        step: 1,
        precision: 0,
        ranges: { ...ADULT_VITAL_BANDS.pulse, critical: [0, 300] },
      },
      {
        key: "spo2",
        labelKey: "vitals.spo2",
        unit: "%",
        icon: <IconDroplet size={18} />,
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
        icon: <IconLungs size={18} />,
        min: 4,
        max: 60,
        step: 1,
        precision: 0,
        ranges: { ...ADULT_VITAL_BANDS.respiratory_rate, critical: [0, 60] },
      },
      {
        key: "weight",
        labelKey: "vitals.weight",
        unit: weightCfg.unit,
        icon: <IconScale size={18} />,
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
        icon: <IconRuler2 size={18} />,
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
        // Charted for children (WHO head circumference-for-age); the growth
        // chart judges it, so no adult range is drawn here.
        key: "head_circumference",
        labelKey: "vitals.headCircumference",
        unit: "cm",
        icon: <IconRulerMeasure size={18} />,
        min: 20,
        max: 70,
        step: 0.1,
        precision: 1,
        ranges: { normal: [0, 999], borderline: [0, 999], critical: [0, 999] },
      },
    ];
  }, [localeConfig.temperature_unit, localeConfig.weight_unit, localeConfig.height_unit]);

  // Filter by hospital config (if set). null = show all.
  const filteredVitalConfigs = enabledVitals
    ? vitalConfigs.filter((v) => enabledVitals.has(v.key))
    : vitalConfigs;

  const ranges = useVitalRanges(filteredVitalConfigs, showBpErrors);
  const showBp =
    !enabledVitals || enabledVitals.has("systolic_bp") || enabledVitals.has("diastolic_bp");
  const bpGrade = completeBloodPressureGrade(values.systolic_bp, values.diastolic_bp);
  const bpLevel = bpGrade && gradeLevel(bpGrade);

  // BMI calculation — convert display values to metric for computation
  const bmiValues = useMemo(() => {
    const rawWeight = values.weight;
    const rawHeight = values.height;
    const weightKg =
      rawWeight !== undefined ? weightToKg(rawWeight, localeConfig.weight_unit) : undefined;
    const heightCm =
      rawHeight !== undefined ? heightToCm(rawHeight, localeConfig.height_unit) : undefined;
    return { weightKg, heightCm };
  }, [values.weight, values.height, localeConfig.weight_unit, localeConfig.height_unit]);

  const bmi = useMemo(
    () => computeBmi(bmiValues.weightKg, bmiValues.heightCm),
    [bmiValues.weightKg, bmiValues.heightCm],
  );

  const map = useMemo(
    () => computeMap(values.systolic_bp, values.diastolic_bp),
    [values.systolic_bp, values.diastolic_bp],
  );

  const toRequest = (nextValues: VitalValues, nextNotes: string): CreateVitalRequest => {
    const req: CreateVitalRequest = {};
    // Temperature is stored as-entered (unit tracked separately)
    if (nextValues.temperature !== undefined) req.temperature = nextValues.temperature;
    if (nextValues.pulse !== undefined) req.pulse = nextValues.pulse;
    if (nextValues.systolic_bp !== undefined) req.systolic_bp = nextValues.systolic_bp;
    if (nextValues.diastolic_bp !== undefined) req.diastolic_bp = nextValues.diastolic_bp;
    if (nextValues.respiratory_rate !== undefined)
      req.respiratory_rate = nextValues.respiratory_rate;
    if (nextValues.spo2 !== undefined) req.spo2 = nextValues.spo2;
    // Convert weight/height to metric for storage
    if (nextValues.weight !== undefined) {
      req.weight_kg =
        Math.round(weightToKg(nextValues.weight, localeConfig.weight_unit) * 1000) / 1000;
    }
    if (nextValues.height !== undefined) {
      req.height_cm = Math.round(heightToCm(nextValues.height, localeConfig.height_unit) * 10) / 10;
    }
    if (nextValues.head_circumference !== undefined) {
      req.head_circumference_cm = Math.round(nextValues.head_circumference * 10) / 10;
    }
    if (nextNotes.trim()) req.notes = nextNotes.trim();
    return req;
  };

  const updateValues = (patch: VitalValues) => {
    setValues((prev) => {
      const next = { ...prev, ...patch };
      onChange?.(toRequest(next, notes), ranges.canSave(next));
      return next;
    });
  };

  const handleChange = (key: string, val: string | number) => {
    const num = typeof val === "string" ? (val === "" ? undefined : Number(val)) : val;
    updateValues({ [key]: num });
  };

  const handleNotesChange = (value: string) => {
    setNotes(value);
    onChange?.(toRequest(values, value), ranges.canSave(values));
  };

  const handleSubmit = () => {
    if (!ranges.canSave(values)) {
      setShowBpErrors(true);
      return;
    }
    onSubmit?.(toRequest(values, notes));
  };

  return (
    <Stack gap="md">
      <SignatureHero
        compact
        eyebrow={t("vitals.title", "Vitals")}
        title={t("vitals.recordVitals", "Record vitals")}
        subtitle={t("vitals.subtitle", "Capture the encounter's vital signs")}
        icon={<IconHeartRateMonitor size={20} />}
      />
      <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="sm">
        {showBp && (
          <Box className={`${styles.vitalCard} ${styles.bpCard}`} data-level={bpLevel}>
            <BloodPressureInput
              label={t("vitals.bloodPressure", "Blood pressure")}
              value={{ systolic: values.systolic_bp, diastolic: values.diastolic_bp }}
              onChange={(bp) =>
                updateValues({ systolic_bp: bp.systolic, diastolic_bp: bp.diastolic })
              }
              showErrors={showBpErrors}
            />
            <Box role="status" aria-live="polite">
              {bpGrade && bpGrade !== "normal" && (
                <Badge size="xs" tone={gradeTone(bpGrade)} mt={4}>
                  {isHypertensiveCrisis(values.systolic_bp, values.diastolic_bp)
                    ? t("vitals.hypertensiveCrisis", "Hypertensive crisis")
                    : `${t("vitals.bloodPressure", "Blood pressure")}: ${gradeLabel(bpGrade)}`}
                </Badge>
              )}
            </Box>
          </Box>
        )}
        {filteredVitalConfigs.map((config) => {
          const val = values[config.key];
          const level = getRangeLevel(config, ranges.gradable(config, val));
          const rangeLabel = getRangeLabel(config);
          const status = getRangeStatus(config, ranges.gradable(config, val));

          const labelId = `${idBase}-${config.key}-label`;
          const name = t(config.labelKey);

          return (
            <Box key={config.key} className={styles.vitalCard} data-level={level}>
              <Group gap={6} mb={4} wrap="nowrap">
                <ThemeIcon
                  aria-hidden
                  size={28}
                  tone={
                    level === "critical" ? "danger" : level === "borderline" ? "warning" : "primary"
                  }
                >
                  {config.icon}
                </ThemeIcon>
                <Box id={labelId}>
                  <Text size="xs" fw={600} lh={1.2}>
                    {name}
                  </Text>
                  <Text size="xs" c="dimmed" lh={1}>
                    {config.unit}
                  </Text>
                </Box>
              </Group>
              {/* Named by its visible label and unit, described by its normal
                  range; the reading's status is announced as it changes. */}
              <NumberField
                aria-labelledby={labelId}
                description={
                  rangeLabel
                    ? `${t("vitals.normalRange", "Normal")} ${rangeLabel} ${config.unit}`
                    : undefined
                }
                inputWrapperOrder={["input", "description", "error"]}
                value={val ?? ""}
                onChange={(v) => handleChange(config.key, v)}
                {...ranges.fieldProps(config, val)}
                decimalScale={config.precision}
                hideControls
                size="sm"
                placeholder="—"
                classNames={{ input: styles.vitalInput }}
                data-testid={`vital-${config.key}`}
              />
              <Group gap={4} mt={4} justify="center">
                <Box role="status" aria-live="polite">
                  {status && (
                    <Badge size="xs" tone={status.color}>
                      {`${name}: ${status.label}`}
                    </Badge>
                  )}
                </Box>
              </Group>
            </Box>
          );
        })}
      </SimpleGrid>

      {/* Auto-calculated values */}
      {(bmi !== null || map !== null) && (
        <Group gap="md" role="status" aria-live="polite">
          {bmi !== null && (
            <Box className={styles.calcBadge}>
              <Text size="xs" c="dimmed">
                {t("vitals.bmi")}
              </Text>
              <Group gap={4}>
                <Text size="sm" fw={700}>
                  {bmi.toFixed(1)}
                </Text>
                <Badge size="xs" tone={getBmiCategory(bmi).color}>
                  {t(getBmiCategory(bmi).labelKey)}
                </Badge>
              </Group>
            </Box>
          )}
          {map !== null && (
            <Box className={styles.calcBadge}>
              <Text size="xs" c="dimmed">
                {t("vitals.map")}
              </Text>
              <Text size="sm" fw={700}>
                {map} mmHg
              </Text>
            </Box>
          )}
        </Group>
      )}

      {showNotes && (
        <TextArea
          label={t("vitals.notes")}
          placeholder={t("vitals.additionalObservations")}
          value={notes}
          onChange={(e) => handleNotesChange(e.currentTarget.value)}
          autosize
          minRows={2}
          maxRows={4}
        />
      )}

      {showActions && (
        <Group justify="flex-end">
          {onCancel && (
            <Button tone="secondary" size="sm" onClick={onCancel}>
              {t("common:cancel")}
            </Button>
          )}
          <Button tone="primary" size="sm" onClick={handleSubmit} loading={isSubmitting}>
            {t("vitals.recordVitals")}
          </Button>
        </Group>
      )}
    </Stack>
  );
}
