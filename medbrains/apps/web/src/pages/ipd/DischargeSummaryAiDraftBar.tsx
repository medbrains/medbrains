import { Group, Stack, Text } from "@mantine/core";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { AiLabel, AiOrb, AiThinkingLoader, Alert, Button, Card, toast } from "@/components/ui";
import { useAiEnabled } from "@/hooks/useAiEnabled";
import { type AiDischargeSummaryDraft, aiClinicalService } from "@/services/ai.service";

interface Props {
  admissionId: string;
  onApplyDraft: (draft: AiDischargeSummaryDraft) => void;
}

/** Setters map for the IPD discharge summary editor fields. */
export interface DischargeFormSetters {
  setFinalDiagnosis: (v: string) => void;
  setConditionAtDischarge: (v: string) => void;
  setCourseInHospital: (v: string) => void;
  setTreatmentGiven: (v: string) => void;
  setInvestigationSummary: (v: string) => void;
  setFollowUpInstructions: (v: string) => void;
  setDietaryAdvice: (v: string) => void;
  setActivityRestrictions: (v: string) => void;
  setWarningSigns: (v: string) => void;
}

/** Merges non-empty AI draft fields into existing form setters without overwriting blanks. */
export function mergeDischargeDraft(
  d: AiDischargeSummaryDraft,
  setters: DischargeFormSetters,
): void {
  const pairs: Array<[string | null | undefined, (v: string) => void]> = [
    [d.final_diagnosis, setters.setFinalDiagnosis],
    [d.condition_at_discharge, setters.setConditionAtDischarge],
    [d.course_in_hospital, setters.setCourseInHospital],
    [d.treatment_given, setters.setTreatmentGiven],
    [d.investigation_summary, setters.setInvestigationSummary],
    [d.follow_up_instructions, setters.setFollowUpInstructions],
    [d.dietary_advice, setters.setDietaryAdvice],
    [d.activity_restrictions, setters.setActivityRestrictions],
    [d.warning_signs, setters.setWarningSigns],
  ];
  for (const [val, set] of pairs) {
    if (val) set(val);
  }
}

/** Loads an existing saved discharge summary into the editor setters. */
export function loadDischargeForm(
  s: {
    final_diagnosis?: string | null;
    condition_at_discharge?: string | null;
    course_in_hospital?: string | null;
    treatment_given?: string | null;
    investigation_summary?: string | null;
    follow_up_instructions?: string | null;
    dietary_advice?: string | null;
    activity_restrictions?: string | null;
    warning_signs?: string | null;
  },
  setters: DischargeFormSetters,
): void {
  setters.setFinalDiagnosis(s.final_diagnosis ?? "");
  setters.setConditionAtDischarge(s.condition_at_discharge ?? "");
  setters.setCourseInHospital(s.course_in_hospital ?? "");
  setters.setTreatmentGiven(s.treatment_given ?? "");
  setters.setInvestigationSummary(s.investigation_summary ?? "");
  setters.setFollowUpInstructions(s.follow_up_instructions ?? "");
  setters.setDietaryAdvice(s.dietary_advice ?? "");
  setters.setActivityRestrictions(s.activity_restrictions ?? "");
  setters.setWarningSigns(s.warning_signs ?? "");
}

/**
 * Non-intrusive AI discharge summary drafter. Renders nothing when hospital AI
 * is switched off; never saves directly — fills editable fields for doctor review.
 */
export function DischargeSummaryAiDraftBar({ admissionId, onApplyDraft }: Props) {
  const { enabled } = useAiEnabled();
  const [missing, setMissing] = useState<string[]>([]);

  const draftMutation = useMutation({
    mutationFn: () => aiClinicalService.draftDischargeSummary(admissionId),
    onSuccess: (draft) => {
      onApplyDraft(draft);
      setMissing(draft.missing_items ?? []);
      toast.success("Draft filled from admission notes — review every section before saving.", {
        title: "AI draft ready",
      });
    },
    onError: (err: Error) => toast.error(err.message, { title: "Could not draft summary" }),
  });

  if (!enabled) return null;

  return (
    <Card withBorder padding="xs">
      <Stack gap="xs">
        <Group justify="space-between" wrap="wrap" gap="xs">
          <Group gap="xs">
            <AiOrb variant="halo" size={18} state={draftMutation.isPending ? "thinking" : "idle"} />
            <AiLabel />
            <Text size="xs" fw={600}>
              Draft discharge summary from admission notes, MAR &amp; labs
            </Text>
          </Group>
          <Button
            size="xs"
            tone="accent"
            loading={draftMutation.isPending}
            onClick={() => draftMutation.mutate()}
          >
            Draft with AI
          </Button>
        </Group>

        {draftMutation.isPending && (
          <AiThinkingLoader
            variant="glass"
            size={20}
            label="Reading admission notes, medications & labs…"
          />
        )}

        {missing.length > 0 && (
          <Alert tone="warning" title="Document before finalizing">
            Not recorded in chart: {missing.join(", ")}.
          </Alert>
        )}
      </Stack>
    </Card>
  );
}
