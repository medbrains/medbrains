/**
 * Workspace 2: Clean 4-Step Clinical Consultation Flow:
 *   Step 1: Video Call & Recording
 *   Step 2: Saved Recordings & Raw Transcript (AWS Transcribe + Live Dictation)
 *   Step 3: Case Sheet, Allergy-Checked e-Rx, Labs & Sign-Off
 *   Step 4: Signed Case Sheets Archive & 7-Format Clinical Export
 */
import {
  ActionIcon,
  Alert,
  Badge,
  Box,
  Button,
  Card,
  CopyButton,
  Group,
  Modal,
  Select,
  Stack,
  Stepper,
  Text,
  Textarea,
  TextInput,
  Title,
} from "@mantine/core";
import {
  IconArrowRight,
  IconCheck,
  IconCopy,
  IconFileExport,
  IconFileText,
  IconHistory,
  IconPlus,
  IconPrinter,
  IconSparkles,
  IconStethoscope,
  IconVideo,
  IconX,
} from "@tabler/icons-react";
import { CaseSheetConverterModal } from "../components/CaseSheetConverterModal";
import { VideoConsultPane } from "../components/VideoConsultPane";
import type { CaseSheetRecord } from "../store/clinicTypes";
import { EmrArchiveStep } from "./EmrArchiveStep";
import { EmrCaseSheetStep } from "./EmrCaseSheetStep";
import { EmrTranscriptStep } from "./EmrTranscriptStep";
import { useEmrDraft } from "./useEmrDraft";

export interface EmrScreenProps {
  selectedVisitId: string;
  initialOpenVideo?: boolean;
  isCloudActive?: boolean;
  onRequireAuth?: () => void;
  onSelectVisit: (id: string) => void;
  onNavigateTab?: (tab: "queue" | "pharmacy" | "labs" | "billing") => void;
  onPrintCaseSheet: (sheet: CaseSheetRecord) => void;
  onPrintDocument: (title: string, body: string) => void;
}

/** Clean 4-step clinical consultation workspace with dedicated Raw Transcript view. */
export function EmrScreen({
  selectedVisitId,
  initialOpenVideo = false,
  isCloudActive = false,
  onRequireAuth,
  onSelectVisit,
  onNavigateTab,
  onPrintCaseSheet,
  onPrintDocument,
}: EmrScreenProps) {
  const emr = useEmrDraft({
    selectedVisitId,
    initialOpenVideo,
    isCloudActive,
    onRequireAuth,
    onSelectVisit,
  });
  const { activeVisit, latestSheet } = emr;

  return (
    <Stack gap="md">
      <Group justify="space-between" wrap="wrap" gap="sm">
        <Box>
          <Text size="xs" ff="monospace" fw={700} c="blue" tt="uppercase">
            4-Step Clinical Consultation Workflow
          </Text>
          <Title order={2}>Consultation, Transcript &amp; Case Sheet</Title>
        </Box>
        <Group gap="xs" wrap="wrap">
          <Button
            size="xs"
            variant="light"
            color="grape"
            leftSection={<IconFileExport size={15} />}
            onClick={() => {
              emr.setExportTarget(null);
              emr.openConverter();
            }}
          >
            Convert Formats (7)
          </Button>
          <Button
            size="xs"
            leftSection={<IconPrinter size={15} />}
            disabled={!latestSheet}
            onClick={() => latestSheet && onPrintCaseSheet(latestSheet)}
          >
            Print Latest PDF
          </Button>
        </Group>
      </Group>

      <Card withBorder padding="sm" radius="md">
        <Group justify="space-between" align="flex-end" wrap="wrap" gap="sm">
          <Select
            w={{ base: "100%", sm: 340 }}
            size="xs"
            label="Active Patient"
            placeholder="Select patient from queue"
            value={activeVisit?.id ?? null}
            onChange={emr.handleVisitChange}
            data={emr.visits.map((v) => ({
              value: v.id,
              label: `${v.token} · ${v.patient} (${v.ageSex}) — ${v.complaint}`,
            }))}
          />
          <Group gap="xs" wrap="wrap" align="center">
            <Text size="xs" fw={600} c="dimmed">
              Allergies:
            </Text>
            {activeVisit && activeVisit.allergies.length > 0 ? (
              activeVisit.allergies.map((a) => (
                <Badge
                  key={a}
                  color="red"
                  variant="light"
                  rightSection={
                    <ActionIcon
                      size="xs"
                      color="red"
                      variant="transparent"
                      aria-label={`Remove ${a}`}
                      onClick={() => emr.removeAllergyFromVisit(activeVisit.id, a)}
                    >
                      <IconX size={11} />
                    </ActionIcon>
                  }
                >
                  {a}
                </Badge>
              ))
            ) : (
              <Badge color="gray" variant="light">
                NKDA
              </Badge>
            )}
            <TextInput
              size="xs"
              w={170}
              placeholder="+ Add allergy..."
              value={emr.newAllergy}
              onChange={(e) => emr.setNewAllergy(e.currentTarget.value)}
            />
            <Button
              size="xs"
              variant="default"
              leftSection={<IconPlus size={13} />}
              onClick={emr.handleAddAllergy}
            >
              Add
            </Button>
          </Group>
        </Group>
      </Card>

      <Stepper
        active={emr.step}
        onStepClick={emr.setStep}
        allowNextStepsSelect
        size="xs"
        styles={{ steps: { flexWrap: "wrap", gap: 8 } }}
      >
        <Stepper.Step label="1. Video" description="Call & record" icon={<IconVideo size={15} />}>
          {activeVisit ? (
            <Stack gap="sm" pt="md">
              <VideoConsultPane
                clinic={emr.clinic}
                visit={activeVisit}
                speechLang={emr.speechLang}
                onVoiceDraftReady={emr.handleMedBrainsVoiceDraft}
                onRecordingSaved={() => emr.setStep(1)}
              />
              <Group justify="flex-end">
                <Button
                  variant="light"
                  rightSection={<IconArrowRight size={15} />}
                  onClick={() => emr.setStep(1)}
                >
                  Step 2: Recordings &amp; Raw Transcript
                </Button>
              </Group>
            </Stack>
          ) : (
            <Alert color="blue" variant="light" mt="md">
              Add a patient in Workspace 1 · Queue &amp; Telehealth first to start a consultation.
            </Alert>
          )}
        </Stepper.Step>
        <Stepper.Step
          label="2. Transcript"
          description={
            emr.recordings.length > 0 ? `${emr.recordings.length} saved` : "Audio + raw text"
          }
          icon={<IconFileText size={15} />}
        >
          <EmrTranscriptStep
            recordings={emr.recordings}
            transcribingRecId={emr.transcribingRecId}
            speechLang={emr.speechLang}
            setSpeechLang={emr.setSpeechLang}
            listening={emr.listening}
            transcript={emr.transcript}
            setTranscript={emr.setTranscript}
            onGoToVideo={() => emr.setStep(0)}
            onTranscribeClip={emr.handleTranscribeClip}
            onOpenRawModal={emr.openRawModal}
            onToggleDictation={emr.toggleDictation}
            onExtractToCaseSheet={emr.handleExtractAndGoToCaseSheet}
            onWriteManually={() => emr.setStep(2)}
          />
        </Stepper.Step>
        <Stepper.Step
          label="3. Case Sheet"
          description="SOAP, Rx & Labs"
          icon={<IconStethoscope size={15} />}
        >
          <EmrCaseSheetStep
            assessmentLabel={emr.specPack.assessmentLabel}
            assessmentPlaceholder={emr.specPack.assessmentPlaceholder}
            clashWarning={emr.clashWarning}
            vitals={emr.vitals}
            setVitals={emr.setVitals}
            specialtyNote={emr.specialtyNote}
            setSpecialtyNote={emr.setSpecialtyNote}
            assessment={emr.assessment}
            setAssessment={emr.setAssessment}
            plan={emr.plan}
            setPlan={emr.setPlan}
            catalogMeds={emr.catalogMeds}
            catalogLabs={emr.catalogLabs}
            pickedMed={emr.pickedMed}
            setPickedMed={emr.setPickedMed}
            pickedLab={emr.pickedLab}
            setPickedLab={emr.setPickedLab}
            stagedMeds={emr.stagedMeds}
            setStagedMeds={emr.setStagedMeds}
            stagedLabs={emr.stagedLabs}
            setStagedLabs={emr.setStagedLabs}
            followUp={emr.followUp}
            setFollowUp={emr.setFollowUp}
            autoBill={emr.autoBill}
            setAutoBill={emr.setAutoBill}
            onApplyTemplate={emr.applyTemplate}
            onAddMed={emr.handleAddMed}
            onPreviewExport={() => {
              emr.setExportTarget(null);
              emr.openConverter();
            }}
            onSign={emr.handleSign}
          />
        </Stepper.Step>
        <Stepper.Step
          label="4. Export"
          description={
            emr.caseSheets.length > 0 ? `${emr.caseSheets.length} signed` : "PDF / Share"
          }
          icon={<IconHistory size={15} />}
        >
          <EmrArchiveStep
            clinicName={emr.clinic.name}
            doctorName={emr.clinic.doctor}
            activePatientPhone={activeVisit?.phone ?? ""}
            caseSheets={emr.caseSheets}
            pendingRxCount={emr.pharmacy.filter((p) => p.status === "Pending").length}
            pendingLabsCount={emr.labs.filter((l) => l.status !== "Reported").length}
            pendingBillsCount={emr.bills.filter((b) => b.mode === "Pending").length}
            onNavigateTab={onNavigateTab}
            onConvertSheet={(cs) => {
              emr.setExportTarget(cs);
              emr.openConverter();
            }}
            onPrintCaseSheet={onPrintCaseSheet}
          />
        </Stepper.Step>
      </Stepper>

      <Modal
        opened={emr.rawModalOpened}
        onClose={emr.closeRawModal}
        size="lg"
        title={
          <Text fw={700}>Raw Consultation Transcript — {activeVisit?.patient ?? "Patient"}</Text>
        }
      >
        <Stack gap="sm">
          <Textarea
            minRows={12}
            autosize
            value={emr.transcript}
            onChange={(e) => emr.setTranscript(e.currentTarget.value)}
          />
          <Group justify="space-between">
            <CopyButton value={emr.transcript}>
              {({ copied, copy }) => (
                <Button
                  variant="default"
                  leftSection={copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                  onClick={copy}
                >
                  {copied ? "Copied Transcript" : "Copy Raw Transcript"}
                </Button>
              )}
            </CopyButton>
            <Button
              color="grape"
              leftSection={<IconSparkles size={15} />}
              onClick={() => {
                emr.closeRawModal();
                emr.handleExtractAndGoToCaseSheet();
              }}
            >
              AI Draft into Case Sheet →
            </Button>
          </Group>
        </Stack>
      </Modal>
      <CaseSheetConverterModal
        opened={emr.converterOpened}
        onClose={emr.closeConverter}
        clinic={emr.clinic}
        sheet={emr.exportTarget ?? emr.liveExportSheet}
        patientPhone={activeVisit?.phone ?? ""}
        onPrintDocument={onPrintDocument}
      />
    </Stack>
  );
}
