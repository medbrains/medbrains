/**
 * Step 3 (Case Sheet) composer for DocTalk EMR: SOAP note, allergy-checked e-Rx, labs, and sign-off.
 */
import {
  ActionIcon,
  Alert,
  Badge,
  Box,
  Button,
  Card,
  Chip,
  Group,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { IconAlertTriangle, IconCheck, IconFileExport, IconX } from "@tabler/icons-react";
import { CLINICAL_TEMPLATES, type ClinicalTemplate } from "../data/clinicalHelpers";

const FOLLOW_UP_OPTIONS = ["None", "3 Days", "7 Days", "15 Days", "1 Month", "3 Months"];

export interface EmrCaseSheetStepProps {
  assessmentLabel: string;
  assessmentPlaceholder: string;
  clashWarning: string | null;
  vitals: string;
  setVitals: (v: string) => void;
  specialtyNote: string;
  setSpecialtyNote: (v: string) => void;
  assessment: string;
  setAssessment: (v: string) => void;
  plan: string;
  setPlan: (v: string) => void;
  catalogMeds: Array<{ name: string; sig: string }>;
  catalogLabs: Array<{ name: string; tat: string }>;
  pickedMed: string | null;
  setPickedMed: (v: string | null) => void;
  pickedLab: string | null;
  setPickedLab: (v: string | null) => void;
  stagedMeds: string[];
  setStagedMeds: (v: string[]) => void;
  stagedLabs: string[];
  setStagedLabs: (v: string[]) => void;
  followUp: string;
  setFollowUp: (v: string) => void;
  autoBill: boolean;
  setAutoBill: (v: boolean) => void;
  onApplyTemplate: (tpl: ClinicalTemplate) => void;
  onAddMed: () => void;
  onPreviewExport: () => void;
  onSign: (e: React.FormEvent) => void;
}

/** Renders the structured Case Sheet, allergy-checked e-Rx, lab ordering, and sign-off form. */
export function EmrCaseSheetStep({
  assessmentLabel,
  assessmentPlaceholder,
  clashWarning,
  vitals,
  setVitals,
  specialtyNote,
  setSpecialtyNote,
  assessment,
  setAssessment,
  plan,
  setPlan,
  catalogMeds,
  catalogLabs,
  pickedMed,
  setPickedMed,
  pickedLab,
  setPickedLab,
  stagedMeds,
  setStagedMeds,
  stagedLabs,
  setStagedLabs,
  followUp,
  setFollowUp,
  autoBill,
  setAutoBill,
  onApplyTemplate,
  onAddMed,
  onPreviewExport,
  onSign,
}: EmrCaseSheetStepProps) {
  return (
    <Card withBorder padding="lg" mt="md">
      <form onSubmit={onSign}>
        <Stack gap="sm">
          <Group justify="space-between" wrap="wrap" gap="xs">
            <Text fw={700} size="md">
              Clinical Case Sheet &amp; e-Rx
            </Text>
            <Select
              size="xs"
              w={240}
              placeholder="Optional protocol template..."
              value={null}
              clearable
              onChange={(id) => {
                const hit = CLINICAL_TEMPLATES.find((t) => t.id === id);
                if (hit) onApplyTemplate(hit);
              }}
              data={CLINICAL_TEMPLATES.map((t) => ({ value: t.id, label: t.label }))}
            />
          </Group>

          {clashWarning && (
            <Alert
              color="red"
              icon={<IconAlertTriangle size={16} />}
              title="Drug-Allergy Safety Block"
            >
              {clashWarning}
            </Alert>
          )}

          <SimpleGrid cols={{ base: 1, md: 2 }} spacing="sm">
            <TextInput
              label="Vitals (Temp / SpO2 / BP / Weight)"
              placeholder="e.g. Temp 98.6°F · SpO2 99% · BP 120/80"
              value={vitals}
              onChange={(e) => setVitals(e.currentTarget.value)}
            />
            <TextInput
              label={assessmentLabel}
              placeholder={assessmentPlaceholder}
              value={specialtyNote}
              onChange={(e) => setSpecialtyNote(e.currentTarget.value)}
            />
          </SimpleGrid>

          <TextInput
            label="Clinical Findings & Assessment (ICD-10 / NAMASTE)"
            placeholder="Enter clinical diagnosis or assessment"
            value={assessment}
            onChange={(e) => setAssessment(e.currentTarget.value)}
            required
          />
          <Textarea
            label="Advice & Follow-Up Plan"
            placeholder="Enter home advice, precautions & review instructions"
            minRows={2}
            value={plan}
            onChange={(e) => setPlan(e.currentTarget.value)}
          />

          <SimpleGrid cols={{ base: 1, md: 2 }} spacing="sm">
            <Group align="flex-end" gap="xs">
              <Select
                flex={1}
                label="Add Medicine (Allergy-Checked)"
                placeholder="Select medicine from catalog"
                searchable
                clearable
                value={pickedMed}
                onChange={setPickedMed}
                data={catalogMeds.map((m) => ({
                  value: m.name,
                  label: `${m.name} (${m.sig})`,
                }))}
              />
              <Button variant="default" onClick={onAddMed}>
                + Rx
              </Button>
            </Group>

            <Group align="flex-end" gap="xs">
              <Select
                flex={1}
                label="Add Lab / Therapy Order"
                placeholder="Select lab or therapy"
                searchable
                clearable
                value={pickedLab}
                onChange={setPickedLab}
                data={catalogLabs.map((l) => ({
                  value: l.name,
                  label: `${l.name} (${l.tat})`,
                }))}
              />
              <Button
                variant="default"
                onClick={() => {
                  if (pickedLab && !stagedLabs.includes(pickedLab)) {
                    setStagedLabs([...stagedLabs, pickedLab]);
                  }
                }}
              >
                + Lab
              </Button>
            </Group>
          </SimpleGrid>

          {(stagedMeds.length > 0 || stagedLabs.length > 0) && (
            <Group gap="xs">
              {stagedMeds.map((m) => (
                <Badge
                  key={m}
                  color="blue"
                  variant="light"
                  rightSection={
                    <ActionIcon
                      size="xs"
                      variant="transparent"
                      aria-label={`Remove ${m}`}
                      onClick={() => setStagedMeds(stagedMeds.filter((x) => x !== m))}
                    >
                      <IconX size={12} />
                    </ActionIcon>
                  }
                >
                  Rx: {m}
                </Badge>
              ))}
              {stagedLabs.map((l) => (
                <Badge
                  key={l}
                  color="teal"
                  variant="light"
                  rightSection={
                    <ActionIcon
                      size="xs"
                      variant="transparent"
                      aria-label={`Remove ${l}`}
                      onClick={() => setStagedLabs(stagedLabs.filter((x) => x !== l))}
                    >
                      <IconX size={12} />
                    </ActionIcon>
                  }
                >
                  Lab: {l}
                </Badge>
              ))}
            </Group>
          )}

          <Group justify="space-between" wrap="wrap" gap="sm" mt="xs">
            <Box>
              <Text size="xs" fw={600} mb={4}>
                Follow-Up Recall
              </Text>
              <Chip.Group
                value={followUp}
                onChange={(v) => typeof v === "string" && setFollowUp(v)}
              >
                <Group gap={6}>
                  {FOLLOW_UP_OPTIONS.map((opt) => (
                    <Chip key={opt} value={opt} size="xs">
                      {opt}
                    </Chip>
                  ))}
                </Group>
              </Chip.Group>
            </Box>
            <Switch
              label="Auto-create front-desk invoice on Sign-Off"
              checked={autoBill}
              onChange={(e) => setAutoBill(e.currentTarget.checked)}
            />
          </Group>

          <Group justify="space-between" mt="sm" wrap="wrap">
            <Button
              variant="light"
              color="grape"
              leftSection={<IconFileExport size={15} />}
              onClick={() => {
                onPreviewExport();
              }}
            >
              Preview &amp; Convert Formats (7)
            </Button>
            <Button type="submit" leftSection={<IconCheck size={16} />}>
              Sign &amp; Dispatch Case Sheet
            </Button>
          </Group>
        </Stack>
      </form>
    </Card>
  );
}
