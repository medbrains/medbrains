import { Group, SimpleGrid, Stack, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import {
  type AiPreauthScrubReport,
  type AiTpaPreauthScrubRequest,
  aiApi,
} from "@medbrains/api/modules/ai";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { type Control, Controller, useForm } from "react-hook-form";
import {
  AiLabel,
  AiOrb,
  AiThinkingLoader,
  Button,
  Input,
  Modal,
  MultiSelect,
  NumberField,
  TextArea,
  toast,
} from "@/components/ui";
import { useAiEnabled } from "@/hooks/useAiEnabled";
import { TpaPreauthScrubResult } from "./TpaPreauthScrubResult";

interface ScrubFormValues {
  diagnosis_summary: string;
  icd10_codes: string;
  proposed_procedure: string;
  room_category: string;
  policy_room_rent_cap_per_day: number | string;
  selected_room_rate_per_day: number | string;
  attached_documents: string[];
  hours_since_admission_or_request: number | string;
  clinical_notes: string;
}

const DOC_OPTIONS = [
  "Photo ID / KYC",
  "Insurance policy card / e-card",
  "Doctor clinical notes",
  "Lab / imaging investigation report",
  "Signed cashless consent",
];

/** Builds default RHF values for the TPA pre-auth scrubber modal. */
function defaultScrubValues(diagnosis: string, procedure: string): ScrubFormValues {
  return {
    diagnosis_summary: diagnosis,
    icd10_codes: "",
    proposed_procedure: procedure,
    room_category: "",
    policy_room_rent_cap_per_day: "",
    selected_room_rate_per_day: "",
    attached_documents: ["Photo ID / KYC", "Insurance policy card / e-card"],
    hours_since_admission_or_request: "",
    clinical_notes: "",
  };
}

/** Converts form values into the typed API request payload. */
function toScrubRequest(vals: ScrubFormValues, patientId?: string): AiTpaPreauthScrubRequest {
  /** Coerces a numeric form field to an optional finite number. */
  const num = (v: number | string) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  return {
    patient_id: patientId,
    diagnosis_summary: vals.diagnosis_summary,
    icd10_codes: vals.icd10_codes
      .split(",")
      .map((c) => c.trim())
      .filter(Boolean),
    proposed_procedure: vals.proposed_procedure,
    room_category: vals.room_category || undefined,
    policy_room_rent_cap_per_day: num(vals.policy_room_rent_cap_per_day),
    selected_room_rate_per_day: num(vals.selected_room_rate_per_day),
    attached_documents: vals.attached_documents,
    hours_since_admission_or_request: num(vals.hours_since_admission_or_request),
    clinical_notes: vals.clinical_notes || undefined,
  };
}

/** Core clinical & room-rent input fields for the TPA pre-auth scrubber. */
function ScrubCoreFields({ control }: { control: Control<ScrubFormValues> }) {
  return (
    <Stack gap="xs">
      <Controller
        control={control}
        name="diagnosis_summary"
        render={({ field }) => (
          <Input label="Diagnosis summary" placeholder="e.g. Acute appendicitis" {...field} />
        )}
      />
      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs">
        <Controller
          control={control}
          name="icd10_codes"
          render={({ field }) => (
            <Input label="ICD-10 codes (comma separated)" placeholder="K35.80" {...field} />
          )}
        />
        <Controller
          control={control}
          name="proposed_procedure"
          render={({ field }) => <Input label="Proposed procedure / line of care" {...field} />}
        />
      </SimpleGrid>
      <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="xs">
        <Controller
          control={control}
          name="room_category"
          render={({ field }) => (
            <Input label="Room category" placeholder="Twin / Deluxe" {...field} />
          )}
        />
        <Controller
          control={control}
          name="policy_room_rent_cap_per_day"
          render={({ field }) => (
            <NumberField
              label="Policy cap / day"
              min={0}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        />
        <Controller
          control={control}
          name="selected_room_rate_per_day"
          render={({ field }) => (
            <NumberField
              label="Selected room / day"
              min={0}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        />
      </SimpleGrid>
    </Stack>
  );
}

/** Packet attachment, IRDAI SLA timer, and clinical note fields for the TPA scrubber. */
function ScrubPacketFields({ control }: { control: Control<ScrubFormValues> }) {
  return (
    <Stack gap="xs">
      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs">
        <Controller
          control={control}
          name="attached_documents"
          render={({ field }) => (
            <MultiSelect
              label="Attached packet documents"
              data={DOC_OPTIONS}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        />
        <Controller
          control={control}
          name="hours_since_admission_or_request"
          render={({ field }) => (
            <NumberField
              label="Hours elapsed (IRDAI SLA)"
              min={0}
              decimalScale={1}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        />
      </SimpleGrid>
      <Controller
        control={control}
        name="clinical_notes"
        render={({ field }) => (
          <TextArea label="Supporting clinical notes" minRows={2} {...field} />
        )}
      />
    </Stack>
  );
}

interface Props {
  patientId?: string;
  initialDiagnosis?: string;
  initialProcedure?: string;
  onApplyJustification?: (text: string) => void;
}

/**
 * AI TPA Pre-Authorisation Scrubber modal trigger (`MB-258`).
 * Renders nothing when hospital AI is switched off; never auto-submits pre-auths.
 */
export function TpaPreauthAiScrubTrigger({
  patientId,
  initialDiagnosis = "",
  initialProcedure = "",
  onApplyJustification,
}: Props) {
  const { enabled } = useAiEnabled();
  const [opened, { open, close }] = useDisclosure(false);
  const [report, setReport] = useState<AiPreauthScrubReport | null>(null);
  const { control, handleSubmit, reset } = useForm<ScrubFormValues>({
    defaultValues: defaultScrubValues(initialDiagnosis, initialProcedure),
  });

  const scrubMutation = useMutation({
    mutationFn: (payload: AiTpaPreauthScrubRequest) => aiApi.scrubTpaPreauth(payload),
    onSuccess: (data) => {
      setReport(data);
      toast.success("Pre-auth scrub completed — review gaps before TPA submission.", {
        title: "AI scrub ready",
      });
    },
    onError: (err: Error) => toast.error(err.message, { title: "Could not scrub pre-auth" }),
  });

  if (!enabled) return null;

  /** Resets prior scrub state and opens the TPA pre-auth scrubber modal. */
  const handleOpen = () => {
    setReport(null);
    reset(defaultScrubValues(initialDiagnosis, initialProcedure));
    open();
  };

  return (
    <>
      <Button
        size="xs"
        tone="accent"
        leftSection={<AiOrb variant="halo" size={14} state="idle" />}
        onClick={handleOpen}
      >
        AI Pre-Auth Scrub
      </Button>

      <Modal opened={opened} onClose={close} title="AI TPA Pre-Auth Scrubber" size="lg">
        <Stack gap="sm">
          <Group gap="xs">
            <AiOrb variant="halo" size={18} state={scrubMutation.isPending ? "thinking" : "idle"} />
            <AiLabel />
            <Text size="xs" c="dimmed">
              Checks medical necessity, missing ICD-10/docs, room-rent cap &amp; IRDAI 3-hour SLA.
            </Text>
          </Group>

          <form onSubmit={handleSubmit((v) => scrubMutation.mutate(toScrubRequest(v, patientId)))}>
            <Stack gap="xs">
              <ScrubCoreFields control={control} />
              <ScrubPacketFields control={control} />
              <Group justify="flex-end">
                <Button type="submit" tone="accent" loading={scrubMutation.isPending}>
                  Run Pre-Auth Scrub
                </Button>
              </Group>
            </Stack>
          </form>

          {scrubMutation.isPending && (
            <AiThinkingLoader variant="glass" size={20} label="Checking TPA packet compliance…" />
          )}

          {report && (
            <TpaPreauthScrubResult
              report={report}
              onApplyJustification={
                onApplyJustification
                  ? (txt) => {
                      onApplyJustification(txt);
                      close();
                    }
                  : undefined
              }
            />
          )}
        </Stack>
      </Modal>
    </>
  );
}
