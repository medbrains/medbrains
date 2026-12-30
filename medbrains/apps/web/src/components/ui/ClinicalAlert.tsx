import { Group, Stack, Text } from "@mantine/core";
import { IconAlertTriangle, IconBan, IconInfoCircle } from "@tabler/icons-react";
import { type ReactNode, useState } from "react";
import { Alert, type AlertTone } from "./Alert";
import { Badge, type BadgeTone } from "./Badge";
import { Button } from "./Button";
import { Input } from "./Input";
import { Select } from "./Select";

/** Aviation Dark-Cockpit 3-tier clinical alert governance levels. */
export type ClinicalAlertTier = "passive" | "warning" | "hard-stop";

/** Structured clinical override payload submitted on warning confirmations. */
export interface ClinicalOverridePayload {
  reasonCode: string;
  reasonLabel: string;
  note?: string;
}

/** Standard ONC SAFER-aligned clinical override taxonomy codes. */
export const CLINICAL_OVERRIDE_REASONS = [
  { value: "benefit_outweighs_risk", label: "Benefit outweighs risk" },
  { value: "dose_adjusted_renal", label: "Dose adjusted for renal function" },
  { value: "patient_already_tolerating", label: "Patient already tolerating" },
  { value: "specialist_approved", label: "Specialist approved" },
] as const;

export interface ClinicalAlertProps {
  tier: ClinicalAlertTier;
  title: string;
  message: string;
  requiredAction?: string;
  overrideReasons?: ReadonlyArray<{ value: string; label: string }>;
  selectedReason?: string;
  onOverride?: (payload: ClinicalOverridePayload) => void;
}

const TIER: Record<ClinicalAlertTier, [AlertTone, BadgeTone, string, ReactNode]> = {
  passive: ["info", "neutral", "Advisory", <IconInfoCircle key="p" size={16} />],
  warning: ["warning", "warning", "Warning", <IconAlertTriangle key="w" size={16} />],
  "hard-stop": ["danger", "danger", "Hard stop", <IconBan key="h" size={16} />],
};

/** Three-tier Dark-Cockpit clinical alert (`passive` | `warning` | `hard-stop`). */
export function ClinicalAlert(props: ClinicalAlertProps) {
  const { tier, title, message, requiredAction, selectedReason = "", onOverride } = props;
  const reasons = props.overrideReasons ?? CLINICAL_OVERRIDE_REASONS;
  const [prevSelected, setPrevSelected] = useState(selectedReason);
  const [reasonCode, setReasonCode] = useState(selectedReason);
  const [note, setNote] = useState("");
  const [confirmed, setConfirmed] = useState(Boolean(selectedReason));
  if (prevSelected !== selectedReason) {
    setPrevSelected(selectedReason);
    setReasonCode(selectedReason);
    setConfirmed(Boolean(selectedReason));
    if (!selectedReason) setNote("");
  }
  const [alertTone, badgeTone, label, icon] = TIER[tier];

  /** Submit the chosen structured override reason and optional note. */
  const handleConfirm = () => {
    const picked = reasons.find((r) => r.value === reasonCode);
    if (!picked || !onOverride) return;
    const trimmed = note.trim();
    onOverride({
      reasonCode: picked.value,
      reasonLabel: picked.label,
      ...(trimmed && { note: trimmed }),
    });
    setConfirmed(true);
  };

  return (
    <Alert
      tone={alertTone}
      icon={icon}
      role={tier === "passive" ? "status" : "alert"}
      aria-live={tier === "hard-stop" ? "assertive" : "polite"}
    >
      <Stack gap={6}>
        <Group gap="xs">
          <Badge size="xs" tone={badgeTone}>
            {label}
          </Badge>
          <Text size="sm" fw={600}>
            {title}
          </Text>
          {confirmed && tier === "warning" && (
            <Badge size="xs" tone="success">
              Override recorded
            </Badge>
          )}
        </Group>
        <Text size="sm">{message}</Text>
        {tier === "hard-stop" && (
          <Text size="sm" fw={600}>
            Required fix: {requiredAction ?? "Modify or remove the conflicting order to proceed."}
          </Text>
        )}
        {tier === "warning" && requiredAction && (
          <Text size="xs" c="dimmed">
            Recommended action: {requiredAction}
          </Text>
        )}
        {tier === "warning" && onOverride && (
          <Stack gap="xs">
            <Select
              size="xs"
              label="Override reason"
              placeholder="Select clinical override reason"
              data={[...reasons]}
              value={reasonCode || null}
              onChange={(v) => {
                setReasonCode(v ?? "");
                setConfirmed(false);
              }}
              required
            />
            <Input
              size="xs"
              label="Clinical note (optional)"
              placeholder="Monitoring plan or clinical context"
              value={note}
              onChange={(e) => {
                setNote(e.currentTarget.value);
                setConfirmed(false);
              }}
            />
            <Group>
              <Button size="xs" tone="secondary" disabled={!reasonCode} onClick={handleConfirm}>
                Confirm override
              </Button>
            </Group>
          </Stack>
        )}
      </Stack>
    </Alert>
  );
}
