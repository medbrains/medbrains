import { Box, Group, SimpleGrid, Text } from "@mantine/core";
import { IconRulerMeasure, IconScale } from "@tabler/icons-react";
import { useState } from "react";
import { Badge, type BadgeTone, Button, NumberField } from "@/components/ui";
import { meterPercent, type RangeLevel, type VitalConfig } from "./VitalMetricCard";
import styles from "./vitals-recorder.module.scss";

interface BmiMeta {
  value: number;
  label: string;
  tone: BadgeTone;
  level: RangeLevel;
}

interface VitalAnthroCardProps {
  weightCfg?: VitalConfig;
  heightCfg?: VitalConfig;
  headCfg?: VitalConfig;
  weightName: string;
  heightName: string;
  headName: string;
  title: string;
  bmi: BmiMeta | null;
  idBase: string;
  values: Record<string, number | undefined>;
  onChange: (key: string, val: string | number) => void;
}

/**
 * Stitch-designed combined Weight & Height card matching the height of the
 * other 5 vital cards. Pediatric head circumference expands on demand (or
 * automatically if already populated) so the 3×2 grid stays compact and balanced.
 */
export function VitalAnthroCard({
  weightCfg,
  heightCfg,
  headCfg,
  weightName,
  heightName,
  headName,
  title,
  bmi,
  idBase,
  values,
  onChange,
}: VitalAnthroCardProps) {
  const [showHead, setShowHead] = useState(values.head_circumference !== undefined);
  const bmiFill = bmi ? meterPercent(bmi.value, 14, 40) : 0;

  return (
    <Box className={styles.metricCard} data-level={bmi?.level ?? null}>
      <Group justify="space-between" align="center" gap="xs" wrap="nowrap">
        <Group gap={6} wrap="nowrap">
          <Box c="var(--mb-text-muted)" aria-hidden>
            <IconScale size={16} />
          </Box>
          <Text size="xs" fw={600} lh={1.2}>
            {title}
          </Text>
        </Group>
        <Group gap={4} wrap="nowrap">
          {headCfg && !showHead && (
            <Button
              size="xs"
              tone="secondary"
              leftSection={<IconRulerMeasure size={16} />}
              onClick={() => setShowHead(true)}
            >
              + Head
            </Button>
          )}
          <Box role="status" aria-live="polite">
            {bmi && (
              <Badge size="xs" tone={bmi.tone}>
                {`${bmi.value.toFixed(1)} · ${bmi.label}`}
              </Badge>
            )}
          </Box>
        </Group>
      </Group>

      <SimpleGrid cols={weightCfg && heightCfg ? 2 : 1} spacing="xs">
        {weightCfg && (
          <AnthroField
            cfg={weightCfg}
            name={weightName}
            labelId={`${idBase}-weight-label`}
            value={values.weight}
            onChange={(v) => onChange("weight", v)}
          />
        )}
        {heightCfg && (
          <AnthroField
            cfg={heightCfg}
            name={heightName}
            labelId={`${idBase}-height-label`}
            value={values.height}
            onChange={(v) => onChange("height", v)}
          />
        )}
      </SimpleGrid>

      {headCfg && showHead && (
        <AnthroField
          cfg={headCfg}
          name={headName}
          labelId={`${idBase}-head-label`}
          value={values.head_circumference}
          onChange={(v) => onChange("head_circumference", v)}
        />
      )}

      <Group justify="space-between" align="center">
        <Text size="xs" c="dimmed">
          BMI meter
        </Text>
        <Text size="xs" c="dimmed" ff="monospace">
          18.5–24.9
        </Text>
      </Group>
      <Box className={styles.meterTrack} aria-hidden>
        <Box
          className={styles.meterFill}
          data-level={bmi?.level ?? null}
          style={{ width: `${bmiFill}%` }}
        />
      </Box>
    </Box>
  );
}

/** One labeled numeric input inside the anthropometry card, keeping unit in its accessible name. */
function AnthroField({
  cfg,
  name,
  labelId,
  value,
  onChange,
}: {
  cfg: VitalConfig;
  name: string;
  labelId: string;
  value: number | undefined;
  onChange: (v: string | number) => void;
}) {
  return (
    <Box>
      <Group justify="space-between" mb={2} id={labelId} wrap="nowrap">
        <Text size="xs" c="dimmed" lh={1.1}>
          {name}
        </Text>
        <Text size="xs" c="dimmed" ff="monospace" lh={1.1}>
          {cfg.unit}
        </Text>
      </Group>
      <NumberField
        aria-labelledby={labelId}
        value={value ?? ""}
        onChange={onChange}
        min={cfg.min}
        max={cfg.max}
        step={cfg.step}
        decimalScale={cfg.precision}
        hideControls
        size="sm"
        placeholder="—"
        classNames={{ input: styles.anthroInput }}
        data-testid={`vital-${cfg.key}`}
      />
    </Box>
  );
}
