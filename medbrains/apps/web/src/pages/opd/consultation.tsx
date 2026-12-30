// OPD ConsultationTab — the visit's case sheet (RFCs/RFC-MODULE-clinical-notes.md).

import { Box, Select, Stack } from "@mantine/core";
import { useHasPermission } from "@medbrains/stores";
import { type ConsultationTemplate, type Note, P } from "@medbrains/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useClinicalEmit } from "@/components";
import { CaseSheet } from "@/components/Clinical/case-sheet/CaseSheet";
import { DictationPanel } from "@/components/Clinical/dictation/DictationPanel";
import { SoapTimeline } from "@/components/Clinical/SoapTimeline";
import { VisitFilePanel } from "@/components/Mrd/file-requests/VisitFilePanel";
import { toast } from "@/components/ui";
import { clinicalNotesService } from "@/services/clinicalNotes.service";
import { opdService } from "@/services/opd.service";

/** The visit's consultation tab: start from a template, dictate, write the case sheet, read earlier notes. */
export function ConsultationTab({
  encounterId,
  patientId,
  onOpenTab,
}: {
  encounterId: string;
  patientId: string;
  onOpenTab?: (tab: string) => void;
}) {
  const emit = useClinicalEmit();
  const queryClient = useQueryClient();
  const canWrite = useHasPermission(P.CLINICAL_NOTES.WRITE);
  const canViewNotes = useHasPermission(P.CLINICAL_NOTES.VIEW);
  const [templateId, setTemplateId] = useState<string | null>(null);

  const { data: notes = [] } = useQuery({
    queryKey: ["clinical-notes", encounterId],
    queryFn: () => clinicalNotesService.listEncounterNotes(encounterId),
    enabled: canViewNotes,
  });
  const { data: templates = [] } = useQuery<ConsultationTemplate[]>({
    queryKey: ["consultation-templates"],
    queryFn: () => opdService.listConsultationTemplates(),
    staleTime: 300_000,
    enabled: canWrite,
  });

  // A template starts the doctor's Consultation note with its complaints and plan.
  const fromTemplate = useMutation({
    mutationFn: (template: ConsultationTemplate) =>
      clinicalNotesService.createNote(encounterId, {
        note_type_code: "consultation",
        sections: [
          { code: "subjective", text: template.chief_complaints.join(", ") },
          { code: "plan", text: template.default_plan ?? "" },
        ],
      }),
    onSuccess: (note: Note) => {
      setTemplateId(null);
      void queryClient.invalidateQueries({ queryKey: ["clinical-notes", encounterId] });
      emit("opd.consultation.saved", {
        consultation_id: note.id,
        encounter_id: encounterId,
        patient_id: patientId,
        source_record_id: note.id,
      });
    },
    onError: (error: Error) => toast.error(error.message, { title: "Template not applied" }),
  });

  const hasMyConsultation = notes.some(
    (n) => n.is_mine && n.note_type_code === "consultation" && n.status !== "entered_in_error",
  );

  return (
    <Stack gap="md">
      <VisitFilePanel encounterId={encounterId} />
      {canWrite && !hasMyConsultation && templates.length > 0 && (
        <Select
          label="Start a consultation note from a template"
          placeholder="Select a consultation template..."
          data={templates.map((t) => ({
            value: t.id,
            label: `${t.name}${t.specialty ? ` (${t.specialty})` : ""}`,
          }))}
          value={templateId}
          onChange={(id) => {
            const template = templates.find((t) => t.id === id);
            if (template) fromTemplate.mutate(template);
          }}
          searchable
          size="xs"
          maw={400}
        />
      )}
      {/* Dictation drafts into the doctor's note; they review before it is saved. */}
      <DictationPanel encounterId={encounterId} notes={notes} onOpenTab={onOpenTab} />
      <Box id="visit-case-sheet">
        <CaseSheet encounterId={encounterId} />
      </Box>
      <SoapTimeline patientId={patientId} encounterId={encounterId} />
    </Stack>
  );
}
