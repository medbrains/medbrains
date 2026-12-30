import { Stack } from "@mantine/core";
import type { BasketWarning, BasketWarningAck } from "@medbrains/types";
import { CLINICAL_OVERRIDE_REASONS, ClinicalAlert } from "@/components/ui";

interface WarningsPanelProps {
  warnings: BasketWarning[];
  acknowledged: BasketWarningAck[];
  onAcknowledge: (code: string, override_reason: string) => void;
}

export function WarningsPanel({ warnings, acknowledged, onAcknowledge }: WarningsPanelProps) {
  if (warnings.length === 0) return null;

  // De-duplicate by code (multiple refs collapse to one banner)
  const byCode = new Map<string, BasketWarning>();
  for (const w of warnings) {
    if (!byCode.has(w.code)) byCode.set(w.code, w);
  }

  return (
    <Stack gap="xs">
      {Array.from(byCode.values()).map((w) => {
        const isBlock = w.severity === "BLOCK";
        const isHardStop = isBlock && w.detail?.hard_stop === true;
        const ack = acknowledged.find((a) => a.code === w.code);
        const matched = CLINICAL_OVERRIDE_REASONS.find(
          (r) => ack?.override_reason.startsWith(r.label) || ack?.override_reason === r.value,
        )?.value;
        const reqAction =
          typeof w.detail?.required_action === "string" ? w.detail.required_action : undefined;
        return (
          <ClinicalAlert
            key={w.code}
            tier={isHardStop ? "hard-stop" : isBlock ? "warning" : "passive"}
            title={w.code}
            message={w.message}
            requiredAction={reqAction}
            selectedReason={matched}
            onOverride={
              isBlock && !isHardStop
                ? ({ reasonLabel, note }) =>
                    onAcknowledge(w.code, note ? `${reasonLabel}: ${note}` : reasonLabel)
                : undefined
            }
          />
        );
      })}
    </Stack>
  );
}
