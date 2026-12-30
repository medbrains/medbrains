import { Group, Stack, Text } from "@mantine/core";
import { type AiRadiologyDraftResponse, aiApi } from "@medbrains/api/modules/ai";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import {
  AiLabel,
  AiOrb,
  AiThinkingLoader,
  Alert,
  Button,
  Card,
  Switch,
  TextArea,
  toast,
} from "@/components/ui";
import { useAiEnabled } from "@/hooks/useAiEnabled";
import { RadiologyDicomRadsPanel } from "./RadiologyDicomRadsPanel";

interface DraftBarProps {
  patientId?: string;
  modality?: string;
  bodyPart?: string | null;
  clinicalIndication?: string | null;
  defaultObstetric?: boolean;
  onApplyDraft: (draft: { findings: string; impression: string; recommendations: string }) => void;
}

/**
 * AI Radiology Findings + Impression drafter with hard PC-PNDT guardrail (`MB-260`).
 * Renders nothing when AI is switched off; never auto-submits or verifies reports.
 */
export function RadiologyAiDraftBar({
  patientId,
  modality = "Imaging",
  bodyPart = "",
  clinicalIndication,
  defaultObstetric = false,
  onApplyDraft,
}: DraftBarProps) {
  const { enabled } = useAiEnabled();
  const [bulletsText, setBulletsText] = useState("");
  const [isObstetric, setIsObstetric] = useState(defaultObstetric);
  const [lastDraft, setLastDraft] = useState<AiRadiologyDraftResponse | null>(null);

  const draftMutation = useMutation({
    mutationFn: () =>
      aiApi.draftRadiologyReport({
        patient_id: patientId,
        modality,
        body_part: bodyPart ?? "",
        clinical_indication: clinicalIndication ?? undefined,
        is_obstetric: isObstetric,
        findings_bullets: bulletsText
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean),
      }),
    onSuccess: (draft) => {
      setLastDraft(draft);
      onApplyDraft({
        findings: draft.findings,
        impression: draft.impression,
        recommendations: draft.recommendations,
      });
      toast.success("Structured report draft filled — radiologist review required before submit.", {
        title: "AI draft ready",
      });
    },
    onError: (err: Error) =>
      toast.error(err.message, { title: "Could not draft radiology report" }),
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
              Draft structured Findings &amp; Impression from brief bullets
            </Text>
          </Group>
          <Button
            size="xs"
            tone="accent"
            loading={draftMutation.isPending}
            disabled={bulletsText.trim().length === 0}
            onClick={() => draftMutation.mutate()}
          >
            Draft Report with AI
          </Button>
        </Group>

        <TextArea
          label="Brief dictation bullets (one per line)"
          placeholder="e.g. Clear bilateral lung fields&#10;Normal cardiothoracic ratio"
          minRows={2}
          value={bulletsText}
          onChange={(e) => setBulletsText(e.currentTarget.value)}
        />

        <Switch
          label="Obstetric ultrasound (enforces PC-PNDT guardrail & statutory declaration)"
          checked={isObstetric}
          onChange={(e) => setIsObstetric(e.currentTarget.checked)}
        />

        {draftMutation.isPending && (
          <AiThinkingLoader variant="glass" size={20} label="Drafting structured report…" />
        )}

        {lastDraft?.pcpndt_redacted_terms && lastDraft.pcpndt_redacted_terms.length > 0 && (
          <Alert tone="danger" title="PC-PNDT Act Guardrail Triggered">
            Restricted fetal-sex phrasing was automatically stripped and replaced per PC-PNDT Act,
            1994. Review the draft carefully before signing.
          </Alert>
        )}

        {lastDraft?.pcpndt_declaration && (
          <Alert tone="info" title="Mandatory PC-PNDT Statutory Declaration Included">
            {lastDraft.pcpndt_declaration}
          </Alert>
        )}
      </Stack>
    </Card>
  );
}

interface ReportFormProps {
  patientId: string;
  bodyPart?: string | null;
  clinicalIndication?: string | null;
  findings: string;
  impression: string;
  recommendations: string;
  isCritical: boolean;
  submitting: boolean;
  onFindingsChange: (v: string) => void;
  onImpressionChange: (v: string) => void;
  onRecommendationsChange: (v: string) => void;
  onCriticalChange: (v: boolean) => void;
  onSubmit: () => void;
}

/** Appends a standardized clinical tag line once without duplicating existing text. */
function appendTagLine(current: string, tag: string): string {
  if (current.includes(tag)) return current;
  return current.trim() ? `${current.trim()}\n${tag}` : tag;
}

/** Radiologist report authoring form with integrated AI drafting bar, DICOM W/L, and RADS guard. */
export function RadiologyReportForm({
  patientId,
  bodyPart,
  clinicalIndication,
  findings,
  impression,
  recommendations,
  isCritical,
  submitting,
  onFindingsChange,
  onImpressionChange,
  onRecommendationsChange,
  onCriticalChange,
  onSubmit,
}: ReportFormProps) {
  const [notifiedClinician, setNotifiedClinician] = useState("");
  const [readbackConfirmed, setReadbackConfirmed] = useState(false);
  const criticalBlocked = isCritical && (!notifiedClinician.trim() || !readbackConfirmed);

  /** Stamps confirmed critical read-back into recommendations before calling submit. */
  const handleGuardedSubmit = () => {
    if (isCritical && notifiedClinician.trim() && readbackConfirmed) {
      onRecommendationsChange(
        appendTagLine(
          recommendations,
          `[CRITICAL READ-BACK CONFIRMED: ${notifiedClinician.trim()}]`,
        ),
      );
    }
    onSubmit();
  };

  return (
    <Stack>
      <RadiologyAiDraftBar
        patientId={patientId}
        bodyPart={bodyPart}
        clinicalIndication={clinicalIndication}
        onApplyDraft={(d) => {
          onFindingsChange(d.findings);
          onImpressionChange(d.impression);
          onRecommendationsChange(d.recommendations);
        }}
      />
      <RadiologyDicomRadsPanel
        isCritical={isCritical}
        notifiedClinician={notifiedClinician}
        readbackConfirmed={readbackConfirmed}
        onNotifiedClinicianChange={setNotifiedClinician}
        onReadbackConfirmedChange={setReadbackConfirmed}
        onInsertWindowTag={(tag) => onFindingsChange(appendTagLine(findings, tag))}
        onInsertRadsTag={(tag) => onImpressionChange(appendTagLine(impression, tag))}
      />
      <TextArea
        label="Findings"
        required
        value={findings}
        onChange={(e) => onFindingsChange(e.currentTarget.value)}
        minRows={4}
      />
      <TextArea
        label="Impression"
        value={impression}
        onChange={(e) => onImpressionChange(e.currentTarget.value)}
      />
      <TextArea
        label="Recommendations"
        value={recommendations}
        onChange={(e) => onRecommendationsChange(e.currentTarget.value)}
      />
      <Switch
        label="Critical Finding"
        checked={isCritical}
        onChange={(e) => onCriticalChange(e.currentTarget.checked)}
      />
      <Button
        tone="primary"
        onClick={handleGuardedSubmit}
        loading={submitting}
        disabled={!findings || criticalBlocked}
      >
        Submit Report
      </Button>
    </Stack>
  );
}
