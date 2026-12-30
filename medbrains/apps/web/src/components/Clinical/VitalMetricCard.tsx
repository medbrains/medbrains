import { Box, Group, Text } from "@mantine/core";
import type { ReactNode } from "react";
import { Badge, type BadgeTone, Button, NumberField } from "@/components/ui";
import type { VitalBands, VitalGrade } from "@/pages/opd/vitals-thresholds";
import { gradeLabel, gradeTone, gradeVital } from "@/pages/opd/vitals-thresholds";
import styles from "./vitals-recorder.module.scss";

export type RangeLevel = "normal" | "borderline" | "critical";

export interface VitalConfig {
  key: string;
  labelKey: string;
  unit: string;
  icon: ReactNode;
  min: number;
  max: number;
  step: number;
  precision: number;
  ranges: VitalBands & { critical: readonly [number, number] };
  /** Optional 1-click quick preset values (e.g. fever temperatures). */
  presets?: readonly number[];
}

/** Maps a clinical grade to the card's border/meter level. */
export function gradeLevel(grade: VitalGrade): RangeLevel {
  if (grade === "normal") return "normal";
  return grade === "low" || grade === "high" ? "borderline" : "critical";
}

/** Formats the normal range label shown below a vital input. */
export function getRangeLabel(config: VitalConfig): string {
  const { normal } = config.ranges;
  if (normal[0] === 0 && normal[1] >= 999) return "";
  return normal[1] === Number.POSITIVE_INFINITY ? `≥${normal[0]}` : `${normal[0]}–${normal[1]}`;
}

/** Computes a bounded meter fill percentage for a reading across its physiological bounds. */
export function meterPercent(val: number | undefined, min: number, max: number): number {
  if (val === undefined || !Number.isFinite(val) || max <= min) return 0;
  return Math.max(8, Math.min(100, Math.round(((val - min) / (max - min)) * 100)));
}

/** Computes badge label & tone for a single numeric reading. */
function rangeStatus(
  config: VitalConfig,
  value: number | undefined,
): { label: string; color: BadgeTone } | null {
  if (value === undefined) return null;
  const grade = gradeVital(value, config.ranges);
  return { label: gradeLabel(grade), color: grade === "normal" ? "success" : gradeTone(grade) };
}

interface VitalMetricCardProps {
  config: VitalConfig;
  name: string;
  normalPrefix: string;
  labelId: string;
  value: number | undefined;
  onChange: (val: string | number) => void;
  /** Optional compact toggle shown in the card header (e.g. Room Air / O2 for SpO2). */
  headerControl?: ReactNode;
}

/**
 * Stitch-designed Carbon vital card: header with title + status badge,
 * full-width bordered monospace input + unit, optional preset row underneath,
 * normal range footer, and 3px color-coded range meter bar.
 */
export function VitalMetricCard({
  config,
  name,
  normalPrefix,
  labelId,
  value,
  onChange,
  headerControl,
}: VitalMetricCardProps) {
  const level = value === undefined ? null : gradeLevel(gradeVital(value, config.ranges));
  const status = rangeStatus(config, value);
  const rangeLabel = getRangeLabel(config);
  const fill = meterPercent(value, config.min, config.max);

  return (
    <Box className={styles.metricCard} data-level={level}>
      <Group justify="space-between" align="center" gap="xs" wrap="nowrap">
        <Group gap={6} wrap="nowrap" id={labelId}>
          <Box c="var(--mb-text-muted)" aria-hidden>
            {config.icon}
          </Box>
          <Text size="xs" fw={600} lh={1.2}>
            {name}
          </Text>
          <Text span size="xs" c="dimmed" className={styles.srOnly}>
            {config.unit}
          </Text>
        </Group>
        <Group gap={4} wrap="nowrap">
          {headerControl}
          <Box role="status" aria-live="polite">
            {status && (
              <Badge size="xs" tone={status.color}>
                <span className={styles.srOnly}>{`${name}: `}</span>
                {status.label}
              </Badge>
            )}
          </Box>
        </Group>
      </Group>

      <Group gap="xs" align="flex-start" wrap="nowrap">
        <Box style={{ flex: 1, minWidth: 0 }}>
          <NumberField
            aria-labelledby={labelId}
            description={rangeLabel ? `${normalPrefix} ${rangeLabel} ${config.unit}` : undefined}
            inputWrapperOrder={["input", "description"]}
            value={value ?? ""}
            onChange={onChange}
            min={config.min}
            max={config.max}
            step={config.step}
            decimalScale={config.precision}
            hideControls
            size="sm"
            placeholder="—"
            rightSection={
              <Text size="xs" c="dimmed" ff="monospace">
                {config.unit}
              </Text>
            }
            rightSectionWidth={42}
            classNames={{ input: styles.metricInput }}
            data-testid={`vital-${config.key}`}
          />
        </Box>
      </Group>

      {config.presets && (
        <Box className={styles.presetRow}>
          {config.presets.map((preset) => (
            <Button
              key={preset}
              size="xs"
              tone={value === preset ? "primary" : "secondary"}
              onClick={() => onChange(preset)}
            >
              {preset.toFixed(1)}
            </Button>
          ))}
        </Box>
      )}

      <Box className={styles.meterTrack} aria-hidden>
        <Box className={styles.meterFill} data-level={level} style={{ width: `${fill}%` }} />
      </Box>
    </Box>
  );
}
