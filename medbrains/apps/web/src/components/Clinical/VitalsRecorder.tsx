import { Box, Group, SimpleGrid, Stack, Text } from "@mantine/core";
import { isBloodPressureValid } from "@medbrains/schemas";
import { useLocaleConfig } from "@medbrains/stores";
import type { CreateVitalRequest } from "@medbrains/types";
import { IconHeartbeat } from "@tabler/icons-react";
import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge, type BadgeTone, Button, Input } from "@/components/ui";
import { heightToCm, weightToKg } from "@/lib/vital-units";
import { bloodPressureGrade, type VitalGrade } from "@/pages/opd/vitals-thresholds";
import { BloodPressureInput } from "./BloodPressureInput";
import { BloodPressureStatus } from "./BloodPressureStatus";
import { useClinicalSetting } from "./useClinicalSetting";
import { VitalAnthroCard } from "./VitalAnthroCard";
import { gradeLevel, meterPercent, type RangeLevel, VitalMetricCard } from "./VitalMetricCard";
import { buildVitalConfigs } from "./vital-configs";
import { VitalsAiDraftBar } from "./vitals-ai-draft";
import { buildVitalRequest, computeNews2, type VitalValues } from "./vitals-quick-parse";
import styles from "./vitals-recorder.module.scss";

const PRIMARY_KEYS = new Set(["pulse", "temperature", "spo2", "respiratory_rate"]);

/** Computes BMI from metric weight (kg) and height (cm). */
function computeBmi(weightKg?: number, heightCm?: number): number | null {
  if (!weightKg || !heightCm || heightCm <= 0) return null;
  const heightM = heightCm / 100;
  return weightKg / (heightM * heightM);
}

/** Classifies adult BMI into a clinical category, badge tone, and card meter level. */
function bmiMeta(bmi: number): { labelKey: string; tone: BadgeTone; level: RangeLevel } {
  if (bmi < 18.5) return { labelKey: "vitals.underweight", tone: "warning", level: "borderline" };
  if (bmi < 25) return { labelKey: "vitals.normal", tone: "success", level: "normal" };
  if (bmi < 30) return { labelKey: "vitals.overweight", tone: "warning", level: "borderline" };
  return { labelKey: "vitals.obese", tone: "danger", level: "critical" };
}

/** Computes Mean Arterial Pressure from systolic and diastolic blood pressure. */
function computeMap(systolic?: number, diastolic?: number): number | null {
  if (!systolic || !diastolic) return null;
  return Math.round((systolic + 2 * diastolic) / 3);
}

/** Returns the BP grade once both systolic and diastolic readings are entered. */
function completeBpGrade(systolic?: number, diastolic?: number): VitalGrade | null {
  if (systolic === undefined || diastolic === undefined) return null;
  return bloodPressureGrade(systolic, diastolic);
}

interface VitalsRecorderProps {
  onSubmit?: (data: CreateVitalRequest) => void;
  onChange?: (data: CreateVitalRequest) => void;
  isSubmitting?: boolean;
  onCancel?: () => void;
  showActions?: boolean;
  showNotes?: boolean;
}

/**
 * Stitch-designed Enterprise Carbon Vitals Recorder: live NEWS2/MAP/BMI strip,
 * 1-line quick-entry parser + AI-gated Hindi fill, 3×2 uniform vital cards
 * with range meters & temperature presets, and Cmd+Enter save footer.
 */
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
  const [onOxygen, setOnOxygen] = useState(false);
  const [showBpErrors, setShowBpErrors] = useState(false);
  const idBase = useId();

  const vitalParameters = useClinicalSetting("vital_parameters");
  const enabledVitals = useMemo(
    () => (Array.isArray(vitalParameters) ? new Set(vitalParameters as string[]) : null),
    [vitalParameters],
  );
  const vitalConfigs = useMemo(() => buildVitalConfigs(localeConfig), [localeConfig]);
  const visible = enabledVitals
    ? vitalConfigs.filter((v) => enabledVitals.has(v.key))
    : vitalConfigs;

  const primaryVitals = visible.filter((v) => PRIMARY_KEYS.has(v.key));
  const weightCfg = visible.find((v) => v.key === "weight");
  const heightCfg = visible.find((v) => v.key === "height");
  const headCfg = visible.find((v) => v.key === "head_circumference");
  const showBp =
    !enabledVitals || enabledVitals.has("systolic_bp") || enabledVitals.has("diastolic_bp");

  const bpGrade = completeBpGrade(values.systolic_bp, values.diastolic_bp);
  const bpLevel = bpGrade ? gradeLevel(bpGrade) : null;
  const map = useMemo(
    () => computeMap(values.systolic_bp, values.diastolic_bp),
    [values.systolic_bp, values.diastolic_bp],
  );
  const bmi = useMemo(() => {
    const wt =
      values.weight !== undefined ? weightToKg(values.weight, localeConfig.weight_unit) : undefined;
    const ht =
      values.height !== undefined ? heightToCm(values.height, localeConfig.height_unit) : undefined;
    return computeBmi(wt, ht);
  }, [values.weight, values.height, localeConfig.weight_unit, localeConfig.height_unit]);

  const tempUnit = localeConfig.temperature_unit === "celsius" ? "C" : "F";
  const news2 = useMemo(() => computeNews2(values, tempUnit), [values, tempUnit]);
  const bmiInfo = bmi !== null ? bmiMeta(bmi) : null;

  /** Builds the metric API payload from current local values and notes. */
  const toRequest = (nextValues: VitalValues, nextNotes: string): CreateVitalRequest =>
    buildVitalRequest(nextValues, nextNotes, localeConfig.weight_unit, localeConfig.height_unit);

  const updateValues = (patch: VitalValues) => {
    setValues((prev) => {
      const next = { ...prev, ...patch };
      onChange?.(toRequest(next, notes));
      return next;
    });
  };

  const handleChange = (key: string, val: string | number) => {
    const num = typeof val === "string" ? (val === "" ? undefined : Number(val)) : val;
    updateValues({ [key]: num });
  };

  const handleNotesChange = (value: string) => {
    setNotes(value);
    onChange?.(toRequest(values, value));
  };

  /** Toggles supplemental oxygen status and keeps the clinical note in sync. */
  const toggleOxygen = () => {
    const next = !onOxygen;
    setOnOxygen(next);
    const cleaned = notes.replace(/\bOn supplemental O2\b\.?\s*/gi, "").trim();
    handleNotesChange(
      next ? (cleaned ? `On supplemental O2. ${cleaned}` : "On supplemental O2") : cleaned,
    );
  };

  const handleSubmit = () => {
    if (!isBloodPressureValid(values.systolic_bp, values.diastolic_bp)) {
      setShowBpErrors(true);
      return;
    }
    onSubmit?.(toRequest(values, notes));
  };

  return (
    <Stack
      gap="sm"
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && showActions) {
          e.preventDefault();
          handleSubmit();
        }
      }}
    >
      <LiveTelemetryBar
        news2={news2}
        map={map}
        bmi={bmi}
        bmiLabel={bmiInfo ? t(bmiInfo.labelKey) : undefined}
        bmiTone={bmiInfo?.tone}
        hasAny={Object.values(values).some((v) => v !== undefined)}
        onClear={() => {
          setValues({});
          setOnOxygen(false);
          onChange?.(toRequest({}, notes));
        }}
      />

      <VitalsAiDraftBar
        locale={localeConfig}
        values={values}
        onPatch={updateValues}
        onNotes={handleNotesChange}
      />

      <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }} spacing="sm">
        {showBp && (
          <Box className={styles.metricCard} data-level={bpLevel}>
            <Group justify="space-between" align="center" gap="xs" wrap="nowrap">
              <Group gap={6} wrap="nowrap">
                <Box c="var(--mb-text-muted)" aria-hidden>
                  <IconHeartbeat size={16} />
                </Box>
                <Text size="xs" fw={600} lh={1.2}>
                  {t("vitals.bloodPressure", "Blood pressure")}
                </Text>
              </Group>
              <Box role="status" aria-live="polite">
                {bpGrade === "normal" ? (
                  <Badge size="xs" tone="success">
                    {t("vitals.normal", "Normal")}
                  </Badge>
                ) : (
                  <BloodPressureStatus
                    systolic={values.systolic_bp}
                    diastolic={values.diastolic_bp}
                    grade={bpGrade}
                  />
                )}
              </Box>
            </Group>
            <BloodPressureInput
              label={t("vitals.bloodPressure", "Blood pressure")}
              value={{ systolic: values.systolic_bp, diastolic: values.diastolic_bp }}
              onChange={(bp) =>
                updateValues({ systolic_bp: bp.systolic, diastolic_bp: bp.diastolic })
              }
              showErrors={showBpErrors}
              hideHeading
              inputClassName={styles.anthroInput}
            />
            <Group justify="space-between" align="center">
              <Text size="xs" c="dimmed" ff="monospace">
                {map !== null ? `MAP ${map} mmHg` : "MAP —"}
              </Text>
              <Text size="xs" c="dimmed" ff="monospace">
                90–129 / 60–84
              </Text>
            </Group>
            <Box className={styles.meterTrack} aria-hidden>
              <Box
                className={styles.meterFill}
                data-level={bpLevel}
                style={{ width: `${meterPercent(values.systolic_bp, 60, 220)}%` }}
              />
            </Box>
          </Box>
        )}

        {primaryVitals.map((config) => (
          <VitalMetricCard
            key={config.key}
            config={config}
            name={t(config.labelKey)}
            normalPrefix={t("vitals.normalRange", "Normal")}
            labelId={`${idBase}-${config.key}-label`}
            value={values[config.key]}
            onChange={(v) => handleChange(config.key, v)}
            headerControl={
              config.key === "spo2" ? (
                <Button size="xs" tone={onOxygen ? "danger" : "secondary"} onClick={toggleOxygen}>
                  {onOxygen ? "O2" : "Room Air"}
                </Button>
              ) : undefined
            }
          />
        ))}

        {(weightCfg || heightCfg || headCfg) && (
          <VitalAnthroCard
            weightCfg={weightCfg}
            heightCfg={heightCfg}
            headCfg={headCfg}
            weightName={t("vitals.weight", "Weight")}
            heightName={t("vitals.height", "Height")}
            headName={t("vitals.headCircumference", "Head circumference")}
            title={t("vitals.weightAndHeight", "Weight & Height")}
            bmi={
              bmi !== null && bmiInfo
                ? {
                    value: bmi,
                    label: t(bmiInfo.labelKey),
                    tone: bmiInfo.tone,
                    level: bmiInfo.level,
                  }
                : null
            }
            idBase={idBase}
            values={values}
            onChange={handleChange}
          />
        )}
      </SimpleGrid>

      {(showNotes || showActions) && (
        <Box className={styles.footerBar}>
          {showNotes && (
            <Box className={styles.notesInline}>
              <Input
                size="sm"
                aria-label={t("vitals.notes", "Notes")}
                placeholder={t(
                  "vitals.additionalObservations",
                  "Add clinical notes or observation...",
                )}
                value={notes}
                onChange={(e) => handleNotesChange(e.currentTarget.value)}
              />
            </Box>
          )}
          {showActions && (
            <Group gap="xs" ml="auto" wrap="nowrap">
              {onCancel && (
                <Button tone="secondary" size="sm" onClick={onCancel}>
                  {t("common:cancel", "Cancel")}
                </Button>
              )}
              <Button tone="primary" size="sm" onClick={handleSubmit} loading={isSubmitting}>
                {t("vitals.recordVitals", "Save Vitals")}
              </Button>
            </Group>
          )}
        </Box>
      )}
    </Stack>
  );
}

/** Live NEWS2, MAP, and BMI telemetry strip (only takes space once any vital is entered). */
function LiveTelemetryBar({
  news2,
  map,
  bmi,
  bmiLabel,
  bmiTone,
  hasAny,
  onClear,
}: {
  news2: { label: string; tone: BadgeTone } | null;
  map: number | null;
  bmi: number | null;
  bmiLabel?: string;
  bmiTone?: BadgeTone;
  hasAny: boolean;
  onClear: () => void;
}) {
  if (!hasAny && !news2 && map === null && bmi === null) return null;
  return (
    <Box className={styles.telemetryRow} role="status" aria-live="polite">
      <Group gap="xs" wrap="wrap">
        {news2 && (
          <Badge size="sm" tone={news2.tone}>
            {news2.label}
          </Badge>
        )}
        {map !== null && (
          <Badge size="sm" tone="neutral">
            {`MAP ${map} mmHg`}
          </Badge>
        )}
        {bmi !== null && bmiLabel && bmiTone && (
          <Badge size="sm" tone={bmiTone}>
            {`BMI ${bmi.toFixed(1)} · ${bmiLabel}`}
          </Badge>
        )}
      </Group>
      {hasAny && (
        <Button size="xs" tone="secondary" onClick={onClear}>
          Clear all
        </Button>
      )}
    </Box>
  );
}
