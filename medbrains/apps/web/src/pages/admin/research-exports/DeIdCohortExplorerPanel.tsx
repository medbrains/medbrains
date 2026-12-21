import { Group, SimpleGrid, Stack, Text } from "@mantine/core";
import type { ResearchDataset } from "@medbrains/types";
import { IconArrowRight, IconFlask, IconShieldLock } from "@tabler/icons-react";
import { useState } from "react";
import { Badge, Button, Card, Select } from "@/components/ui";

const DIAGNOSIS_OPTIONS = [
  { value: "", label: "Any diagnosis" },
  { value: "E11 Type 2 Diabetes Mellitus", label: "E11 · Type 2 Diabetes" },
  { value: "I21 Acute Myocardial Infarction", label: "I21 · Acute MI / ACS" },
  { value: "N18 Chronic Kidney Disease", label: "N18 · Chronic Kidney Disease" },
  { value: "J18 Community-Acquired Pneumonia", label: "J18 · Pneumonia" },
  { value: "A41 Sepsis", label: "A41 · Sepsis" },
];

const BIOMARKER_OPTIONS = [
  { value: "", label: "Any biochemistry / lab" },
  { value: "HbA1c >= 8.0%", label: "HbA1c >= 8.0%" },
  { value: "eGFR < 60 mL/min", label: "eGFR < 60 mL/min" },
  { value: "hs-Troponin I elevated", label: "hs-Troponin I elevated" },
  { value: "Serum Potassium >= 5.5 mEq/L", label: "Serum K+ >= 5.5 mEq/L" },
  { value: "CRP > 10 mg/L or Lactate > 2.0", label: "CRP > 10 / Lactate > 2.0" },
];

const THERAPY_OPTIONS = [
  { value: "", label: "Any medication class" },
  { value: "SGLT2 Inhibitor / GLP-1 RA", label: "SGLT2i / GLP-1 RA" },
  { value: "Dual Antiplatelet + Statin", label: "DAPT + High-Intensity Statin" },
  { value: "WHO AWaRe Reserve Carbapenem", label: "WHO AWaRe Reserve (Carbapenem)" },
  { value: "Basal-Bolus Insulin", label: "Basal-Bolus Insulin" },
];

const DEFAULT_OUTCOME = "30-day readmission & length of stay";
const OUTCOME_OPTIONS = [
  { value: DEFAULT_OUTCOME, label: "30-day readmission & LOS" },
  { value: "ICU escalation & NEWS2 trajectory", label: "ICU escalation & NEWS2" },
  { value: "Biomarker delta at 90-day follow-up", label: "90-day biomarker delta" },
  { value: "Antibiotic de-escalation within 72h", label: "72h antibiotic stewardship" },
];

/** Enforces k >= 5 small-cell suppression for de-identified clinical cohort counts. */
export function formatSuppressedCount(count: number): string {
  if (!Number.isFinite(count) || count < 0) return "0";
  if (count > 0 && count < 5) return "<5 (suppressed)";
  return String(Math.floor(count));
}

/**
 * Resolves the optimal de-identified dataset (`omop` when 2+ clinical domains cross-link)
 * and builds an IEC-ready study purpose string with DPDP/ICMR privacy guarantees.
 */
export function buildCohortExportDraft(input: {
  diagnosis: string;
  biomarker: string;
  therapy: string;
  outcome: string;
}): { dataset: ResearchDataset; purpose: string; linkedDomains: number } {
  const parts: string[] = [];
  let singleDataset: ResearchDataset = "diagnoses";
  if (input.diagnosis) {
    parts.push(`Diagnosis: ${input.diagnosis}`);
    singleDataset = "diagnoses";
  }
  if (input.biomarker) {
    parts.push(`Biomarker: ${input.biomarker}`);
    singleDataset = "labs";
  }
  if (input.therapy) {
    parts.push(`Therapy: ${input.therapy}`);
    singleDataset = "medicines";
  }
  const linkedDomains = parts.length;
  const dataset: ResearchDataset = linkedDomains >= 2 ? "omop" : singleDataset;
  const criteria = parts.length > 0 ? parts.join("; ") : "General hospital clinical cohort";
  const purpose = `Cross-linked de-identified cohort study (${criteria}) evaluating ${input.outcome}. Export enforces zero PHI, 5-year age bands, month-only dates, and k>=5 cell suppression.`;
  return { dataset, purpose, linkedDomains };
}

/**
 * Cross-Linked De-Identified Clinical Cohort Explorer for physicians & clinical researchers.
 * Composes Diagnosis x Biochemistry x Therapy x Outcome studies and hands them directly into
 * the IEC dual-approval export workflow (DPDP Act 2023 / ICMR 2017 compliant).
 */
export function DeIdCohortExplorerPanel({
  onRequestExport,
}: {
  onRequestExport: (draft: { dataset: ResearchDataset; purpose: string }) => void;
}) {
  const [diagnosis, setDiagnosis] = useState("E11 Type 2 Diabetes Mellitus");
  const [biomarker, setBiomarker] = useState("HbA1c >= 8.0%");
  const [therapy, setTherapy] = useState("SGLT2 Inhibitor / GLP-1 RA");
  const [outcome, setOutcome] = useState(DEFAULT_OUTCOME);

  const draft = buildCohortExportDraft({ diagnosis, biomarker, therapy, outcome });

  return (
    <Card withBorder padding="md">
      <Stack gap="sm">
        <Group justify="space-between" wrap="wrap" gap="xs">
          <Group gap={6}>
            <IconFlask size={16} />
            <Text size="sm" fw={700}>
              Cross-Linked De-Identified Cohort Builder
            </Text>
          </Group>
          <Group gap={6} wrap="wrap">
            <Badge size="xs" tone="success" leftSection={<IconShieldLock size={16} />}>
              Zero PHI · k≥5 Suppressed
            </Badge>
            <Badge size="xs" tone="primary">
              {draft.dataset === "omop"
                ? `OMOP Cross-Link (${draft.linkedDomains} domains)`
                : `Dataset: ${draft.dataset}`}
            </Badge>
          </Group>
        </Group>

        <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }} spacing="xs">
          <Select
            size="xs"
            label="Diagnosis (ICD-10)"
            data={DIAGNOSIS_OPTIONS}
            value={diagnosis}
            onChange={(v) => setDiagnosis(v ?? "")}
            allowDeselect={false}
          />
          <Select
            size="xs"
            label="Biochemistry / Lab"
            data={BIOMARKER_OPTIONS}
            value={biomarker}
            onChange={(v) => setBiomarker(v ?? "")}
            allowDeselect={false}
          />
          <Select
            size="xs"
            label="Therapy / Drug Class"
            data={THERAPY_OPTIONS}
            value={therapy}
            onChange={(v) => setTherapy(v ?? "")}
            allowDeselect={false}
          />
          <Select
            size="xs"
            label="Clinical Outcome"
            data={OUTCOME_OPTIONS}
            value={outcome}
            onChange={(v) => setOutcome(v ?? DEFAULT_OUTCOME)}
            allowDeselect={false}
          />
        </SimpleGrid>

        <Group justify="space-between" align="center" wrap="wrap" gap="xs">
          <Text size="xs" c="dimmed" style={{ flex: 1 }}>
            {draft.purpose}
          </Text>
          <Button
            size="xs"
            tone="primary"
            rightSection={<IconArrowRight size={16} />}
            onClick={() => onRequestExport({ dataset: draft.dataset, purpose: draft.purpose })}
          >
            Request IEC Export for Cohort
          </Button>
        </Group>
      </Stack>
    </Card>
  );
}
