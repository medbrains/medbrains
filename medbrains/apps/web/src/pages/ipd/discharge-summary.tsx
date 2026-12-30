import { nullOn404 } from "@medbrains/api/runtime";

// IPD DischargeSummaryTab — split from ipd.tsx (pure move).

import { Group, Stack, Text, Textarea, TextInput } from "@mantine/core";
import { useHasPermission } from "@medbrains/stores";
import type {
  CreateDischargeSummaryRequest,
  DischargeMedicine,
  IpdDischargeSummary,
  UpdateDischargeSummaryRequest,
} from "@medbrains/types";
import { P } from "@medbrains/types";
import { IconPencil } from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useClinicalEmit } from "@/components";
import { SignRecordButton } from "@/components/Signatures/SignRecordButton";
import { Badge, Button, toast } from "@/components/ui";
import { BUY_OUTSIDE_PRINT } from "@/features/prescription/rxBuyOutside";
import { confirmDestructive } from "@/lib/confirm-destructive";
import { ipdService } from "@/services/ipd.service";
import {
  DischargeSummaryAiDraftBar,
  loadDischargeForm,
  mergeDischargeDraft,
} from "./DischargeSummaryAiDraftBar";
import { DischargeMedicinesEditor } from "./discharge-medicines-editor";

export function DischargeSummaryTab({
  admissionId,
  canCreate,
  patientId,
}: {
  admissionId: string;
  canCreate: boolean;
  patientId: string;
}) {
  const emit = useClinicalEmit();
  const canFinalize = useHasPermission(P.IPD.DISCHARGE_SUMMARY_FINALIZE);
  const queryClient = useQueryClient();

  const { data: existing } = useQuery({
    queryKey: ["ipd-discharge-summary", admissionId],
    queryFn: () => ipdService.getDischargeSummary(admissionId).catch(nullOn404),
  });

  const [finalDiagnosis, setFinalDiagnosis] = useState("");
  const [conditionAtDischarge, setConditionAtDischarge] = useState("");
  const [courseInHospital, setCourseInHospital] = useState("");
  const [treatmentGiven, setTreatmentGiven] = useState("");
  const [investigationSummary, setInvestigationSummary] = useState("");
  const [followUpInstructions, setFollowUpInstructions] = useState("");
  const [followUpDate, setFollowUpDate] = useState("");
  const [dietaryAdvice, setDietaryAdvice] = useState("");
  const [activityRestrictions, setActivityRestrictions] = useState("");
  const [warningSigns, setWarningSigns] = useState("");
  const [medicines, setMedicines] = useState<DischargeMedicine[]>([]);
  const [editing, setEditing] = useState(false);

  const summary = existing as IpdDischargeSummary | null;
  const formSetters = {
    setFinalDiagnosis,
    setConditionAtDischarge,
    setCourseInHospital,
    setTreatmentGiven,
    setInvestigationSummary,
    setFollowUpInstructions,
    setDietaryAdvice,
    setActivityRestrictions,
    setWarningSigns,
  };

  const createMutation = useMutation({
    mutationFn: (d: CreateDischargeSummaryRequest) =>
      ipdService.createDischargeSummary(admissionId, d),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["ipd-discharge-summary", admissionId] });
      setEditing(false);
    },
  });

  const updateMutation = useMutation({
    mutationFn: (d: UpdateDischargeSummaryRequest) =>
      ipdService.updateDischargeSummary(admissionId, d),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["ipd-discharge-summary", admissionId] });
      setEditing(false);
    },
    onError: (e: Error) => toast.error(e.message, { title: "Cannot save" }),
  });

  const finalizeMutation = useMutation({
    mutationFn: () => ipdService.finalizeDischargeSummary(admissionId),
    onSuccess: (summary) => {
      emit("ipd.discharge.finalized", {
        admission_id: summary.admission_id,
        finalized_at: summary.finalized_at,
        patient_id: patientId,
        source_record_id: summary.id,
        status: summary.status,
        summary_id: summary.id,
      });
      void queryClient.invalidateQueries({ queryKey: ["ipd-discharge-summary", admissionId] });
      toast.success("Discharge summary finalized", { title: "Finalized" });
    },
    onError: (e: Error) => toast.error(e.message, { title: "Cannot finalize" }),
  });

  if (summary && !editing) {
    return (
      <Stack>
        <Group justify="space-between">
          <Group gap="xs">
            <Badge size="lg" tone={summary.status === "finalized" ? "success" : "warning"}>
              {summary.status}
            </Badge>
            {summary.is_signed && (
              <Badge size="lg" tone="success">
                Signed
              </Badge>
            )}
          </Group>
          <Group>
            <SignRecordButton
              recordType="discharge_summary"
              authorId={summary.verified_by ?? summary.prepared_by}
              recordId={summary.id}
              isSigned={Boolean(summary.is_signed)}
              summary="Discharge summary"
              onSigned={() =>
                void queryClient.invalidateQueries({ queryKey: ["discharge-summary", admissionId] })
              }
            />
            {summary.status === "draft" && canCreate && (
              <Button
                tone="secondary"
                size="xs"
                leftSection={<IconPencil size={14} />}
                onClick={() => {
                  loadDischargeForm(summary, formSetters);
                  setFollowUpDate(summary.follow_up_date ?? "");
                  setMedicines(summary.medications_on_discharge ?? []);
                  setEditing(true);
                }}
              >
                Edit
              </Button>
            )}
            {summary.status === "draft" && canFinalize && (
              <Button
                tone="primary"
                size="xs"
                onClick={() => finalizeMutation.mutate()}
                loading={finalizeMutation.isPending}
              >
                Finalize
              </Button>
            )}
          </Group>
        </Group>
        <DischargeSummaryFields summary={summary} />
        {summary.medications_on_discharge?.length > 0 && (
          <Stack gap={4}>
            <Text size="sm" fw={600}>
              Medicines on discharge
            </Text>
            {summary.medications_on_discharge.map((m, i) => (
              <Text key={m.catalog_item_id ?? `outside-${i}`} size="sm">
                {m.drug_name} × {m.quantity}
                {m.instructions ? ` — ${m.instructions}` : ""}
                {m.buy_outside ? ` — ${BUY_OUTSIDE_PRINT}` : ""}
              </Text>
            ))}
          </Stack>
        )}
        {summary.finalized_at && (
          <Text size="xs" c="dimmed">
            Finalized: {new Date(summary.finalized_at).toLocaleString()}
          </Text>
        )}
      </Stack>
    );
  }

  if (!canCreate) {
    return (
      <Text c="dimmed" size="sm">
        No discharge summary. You do not have permission to create one.
      </Text>
    );
  }

  const handleSave = () => {
    const payload = {
      final_diagnosis: finalDiagnosis || undefined,
      condition_at_discharge: conditionAtDischarge || undefined,
      course_in_hospital: courseInHospital || undefined,
      treatment_given: treatmentGiven || undefined,
      investigation_summary: investigationSummary || undefined,
      follow_up_instructions: followUpInstructions || undefined,
      follow_up_date: followUpDate || undefined,
      dietary_advice: dietaryAdvice || undefined,
      activity_restrictions: activityRestrictions || undefined,
      warning_signs: warningSigns || undefined,
      medications_on_discharge: medicines,
    };
    if (summary?.is_signed) {
      // The signature is for what the doctor read; saving changes takes it off.
      confirmDestructive({
        title: "Remove the signature?",
        message:
          "This removes the signature. The summary must be signed again before its medicines can be dispensed.",
        confirmLabel: "Save and remove signature",
        onConfirm: () => updateMutation.mutate(payload),
      });
    } else if (summary) {
      updateMutation.mutate(payload);
    } else {
      createMutation.mutate(payload);
    }
  };

  return (
    <Stack>
      <Text fw={600} size="sm">
        {summary ? "Edit Discharge Summary" : "Create Discharge Summary"}
      </Text>
      <DischargeSummaryAiDraftBar
        admissionId={admissionId}
        onApplyDraft={(d) => mergeDischargeDraft(d, formSetters)}
      />
      <Textarea
        label="Final Diagnosis"
        value={finalDiagnosis}
        onChange={(e) => setFinalDiagnosis(e.currentTarget.value)}
        autosize
        minRows={2}
      />
      <Textarea
        label="Condition at Discharge"
        value={conditionAtDischarge}
        onChange={(e) => setConditionAtDischarge(e.currentTarget.value)}
      />
      <Textarea
        label="Course in Hospital"
        value={courseInHospital}
        onChange={(e) => setCourseInHospital(e.currentTarget.value)}
        autosize
        minRows={3}
      />
      <Textarea
        label="Treatment Given"
        value={treatmentGiven}
        onChange={(e) => setTreatmentGiven(e.currentTarget.value)}
        autosize
        minRows={2}
      />
      <Textarea
        label="Investigation Summary"
        value={investigationSummary}
        onChange={(e) => setInvestigationSummary(e.currentTarget.value)}
      />
      <Textarea
        label="Follow-up Instructions"
        value={followUpInstructions}
        onChange={(e) => setFollowUpInstructions(e.currentTarget.value)}
      />
      <TextInput
        label="Follow-up Date"
        type="date"
        value={followUpDate}
        onChange={(e) => setFollowUpDate(e.currentTarget.value)}
      />
      <Textarea
        label="Dietary Advice"
        value={dietaryAdvice}
        onChange={(e) => setDietaryAdvice(e.currentTarget.value)}
      />
      <Textarea
        label="Activity Restrictions"
        value={activityRestrictions}
        onChange={(e) => setActivityRestrictions(e.currentTarget.value)}
      />
      <Textarea
        label="Warning Signs"
        value={warningSigns}
        onChange={(e) => setWarningSigns(e.currentTarget.value)}
      />
      <DischargeMedicinesEditor value={medicines} onChange={setMedicines} />
      <Group>
        <Button
          tone="primary"
          onClick={handleSave}
          loading={createMutation.isPending || updateMutation.isPending}
        >
          Save
        </Button>
        {editing && (
          <Button tone="ghost" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        )}
      </Group>
    </Stack>
  );
}

// ── Transfer ───────────────────────────────────────────

/** Renders populated narrative fields of a saved discharge summary. */
function DischargeSummaryFields({ summary }: { summary: IpdDischargeSummary }) {
  const rows = [
    ["Diagnosis", summary.final_diagnosis],
    ["Condition", summary.condition_at_discharge],
    ["Course", summary.course_in_hospital],
    ["Treatment", summary.treatment_given],
    ["Investigations", summary.investigation_summary],
    ["Follow-up", summary.follow_up_instructions],
    ["Follow-up Date", summary.follow_up_date],
    ["Diet", summary.dietary_advice],
    ["Activity", summary.activity_restrictions],
    ["Warning Signs", summary.warning_signs],
  ] as const;
  return (
    <>
      {rows.map(([label, val]) =>
        val ? (
          <Text key={label} size="sm">
            <b>{label}:</b> {val}
          </Text>
        ) : null,
      )}
    </>
  );
}
