import { Group, Stack, Text } from "@mantine/core";
import { IconAlertTriangle, IconContrast, IconShieldCheck } from "@tabler/icons-react";
import { useState } from "react";
import { Alert, Badge, Button, Card, Input, Switch } from "@/components/ui";
import { getRadsPrintSpec } from "@/components/ui/clinicalPrintPalette";

export type DicomModalityCode = "CT" | "CR" | "MR" | "US" | "MG";

export interface DicomPresetItem {
  readonly code: string;
  readonly label: string;
  readonly width: number;
  readonly level: number;
}

/** Calibrated DICOM Window Width / Window Level presets matching Rust `agentic_radiology`. */
export const DICOM_MODALITY_PRESETS: Readonly<
  Record<DicomModalityCode, readonly DicomPresetItem[]>
> = {
  CT: [
    { code: "brain", label: "CT Brain", width: 80, level: 40 },
    { code: "stroke", label: "CT Stroke", width: 40, level: 40 },
    { code: "lung", label: "CT Lung", width: 1500, level: -600 },
    { code: "mediastinum", label: "CT Mediastinum", width: 350, level: 50 },
    { code: "bone", label: "CT Bone", width: 2000, level: 500 },
    { code: "abdomen", label: "CT Abdomen", width: 400, level: 40 },
  ],
  CR: [
    { code: "chest", label: "Chest X-Ray", width: 4096, level: 2048 },
    { code: "bone_xr", label: "Bone Detail", width: 2500, level: 1800 },
  ],
  MR: [
    { code: "mr_std", label: "MR Standard", width: 1200, level: 600 },
    { code: "mr_high", label: "MR High Contrast", width: 600, level: 300 },
  ],
  US: [{ code: "us_bmode", label: "B-Mode Grayscale", width: 255, level: 128 }],
  MG: [{ code: "mg_std", label: "Mammography", width: 4096, level: 2048 }],
};

const MODALITY_CODES: readonly DicomModalityCode[] = ["CT", "CR", "MR", "US", "MG"];
const RADS_CATEGORIES = [0, 1, 2, 3, 4, 5, 6] as const;

export interface RadiologySafetyPanelProps {
  isCritical: boolean;
  notifiedClinician: string;
  readbackConfirmed: boolean;
  onNotifiedClinicianChange: (v: string) => void;
  onReadbackConfirmedChange: (v: boolean) => void;
  onInsertWindowTag: (tag: string) => void;
  onInsertRadsTag: (tag: string) => void;
}

/** IPSG 2 critical imaging finding read-back confirmation card. */
function CriticalReadbackAlert({
  notifiedClinician,
  readbackConfirmed,
  onNotifiedClinicianChange,
  onReadbackConfirmedChange,
}: {
  notifiedClinician: string;
  readbackConfirmed: boolean;
  onNotifiedClinicianChange: (v: string) => void;
  onReadbackConfirmedChange: (v: boolean) => void;
}) {
  return (
    <Alert
      tone="danger"
      icon={<IconShieldCheck size={16} />}
      title="Critical Imaging Finding — Read-Back Lock (IPSG 2)"
    >
      <Stack gap="xs" mt={4}>
        <Text size="xs">
          Record the clinician verbally notified and confirm read-back before releasing a critical
          report.
        </Text>
        <Input
          label="Notified clinician name & role"
          placeholder="e.g. Dr. Arvind Rao (ER Duty MO)"
          required
          value={notifiedClinician}
          onChange={(e) => onNotifiedClinicianChange(e.currentTarget.value)}
        />
        <Switch
          label="Clinician read-back confirmed (documented in report audit)"
          checked={readbackConfirmed}
          onChange={(e) => onReadbackConfirmedChange(e.currentTarget.checked)}
        />
      </Stack>
    </Alert>
  );
}

/**
 * DICOM Window/Level preset selector, ACR BI-RADS/TI-RADS severity selector (0–6),
 * and NABH/IPSG 2 critical finding read-back guard for Radiology report authoring.
 */
export function RadiologyDicomRadsPanel({
  isCritical,
  notifiedClinician,
  readbackConfirmed,
  onNotifiedClinicianChange,
  onReadbackConfirmedChange,
  onInsertWindowTag,
  onInsertRadsTag,
}: RadiologySafetyPanelProps) {
  const [modality, setModality] = useState<DicomModalityCode>("CT");
  const [activePreset, setActivePreset] = useState<string>("brain");
  const [radsCategory, setRadsCategory] = useState<number | null>(null);

  const presets = DICOM_MODALITY_PRESETS[modality];
  const radsSpec = radsCategory !== null ? getRadsPrintSpec(radsCategory) : null;
  const isElevatedRads = radsCategory !== null && radsCategory >= 4;

  return (
    <Card withBorder padding="sm">
      <Stack gap="sm">
        <Group justify="space-between" wrap="wrap" gap="xs">
          <Group gap={6}>
            <IconContrast size={16} />
            <Text size="xs" fw={700}>
              DICOM Window / Level Presets
            </Text>
          </Group>
          <Group gap={4}>
            {MODALITY_CODES.map((code) => (
              <Button
                key={code}
                size="xs"
                tone={modality === code ? "primary" : "secondary"}
                onClick={() => {
                  setModality(code);
                  setActivePreset(DICOM_MODALITY_PRESETS[code][0]?.code ?? "");
                }}
              >
                {code}
              </Button>
            ))}
          </Group>
        </Group>

        <Group gap={6} wrap="wrap">
          {presets.map((preset) => (
            <Button
              key={preset.code}
              size="xs"
              tone={activePreset === preset.code ? "primary" : "ghost"}
              onClick={() => {
                setActivePreset(preset.code);
                onInsertWindowTag(
                  `[Reviewed ${preset.label} · W:${preset.width} / L:${preset.level}]`,
                );
              }}
            >
              {preset.label} ({preset.width}/{preset.level})
            </Button>
          ))}
        </Group>

        <Stack gap={6}>
          <Group justify="space-between" wrap="wrap" gap="xs">
            <Text size="xs" fw={700}>
              ACR RADS Category (BI-RADS / TI-RADS / LI-RADS)
            </Text>
            {radsSpec && (
              <Badge size="xs" tone={isElevatedRads ? "danger" : "neutral"}>
                {radsSpec.symbol} · {radsSpec.label}
              </Badge>
            )}
          </Group>
          <Group gap={4} wrap="wrap">
            {RADS_CATEGORIES.map((cat) => {
              const spec = getRadsPrintSpec(cat);
              const selected = radsCategory === cat;
              return (
                <Button
                  key={cat}
                  size="xs"
                  tone={selected ? (cat >= 4 ? "danger" : "primary") : "secondary"}
                  onClick={() => {
                    setRadsCategory(cat);
                    onInsertRadsTag(`[RADS ${spec.symbol}: ${spec.label}]`);
                  }}
                >
                  {spec.symbol}
                </Button>
              );
            })}
          </Group>
          {isElevatedRads && (
            <Alert
              tone="warning"
              icon={<IconAlertTriangle size={16} />}
              title="Elevated RADS Category (CAT 4–6)"
            >
              Suspicious or malignant imaging finding. Senior radiologist verification and clinician
              follow-up are required before auto-dispatch.
            </Alert>
          )}
        </Stack>

        {isCritical && (
          <CriticalReadbackAlert
            notifiedClinician={notifiedClinician}
            readbackConfirmed={readbackConfirmed}
            onNotifiedClinicianChange={onNotifiedClinicianChange}
            onReadbackConfirmedChange={onReadbackConfirmedChange}
          />
        )}
      </Stack>
    </Card>
  );
}
