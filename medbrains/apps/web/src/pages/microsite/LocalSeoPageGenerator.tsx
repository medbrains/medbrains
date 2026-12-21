import { Group, SimpleGrid, Stack, Text } from "@mantine/core";
import { IconAlertTriangle, IconShieldCheck, IconSparkles } from "@tabler/icons-react";
import { useState } from "react";
import { Alert, Badge, Button, Card, Input, Select } from "@/components/ui";

const SPECIALTY_OPTIONS = [
  { value: "orthopedics-knee-pain", label: "Orthopedics & Joint Pain" },
  { value: "obstetrics-maternity", label: "Obstetrics & Maternity Care" },
  { value: "pediatrics-vaccination", label: "Pediatrics & Vaccination" },
  { value: "cardiology-ecg-echo", label: "Cardiology, ECG & Echo" },
  { value: "diabetes-thyroid-clinic", label: "Diabetes & Endocrinology" },
  { value: "dental-implants-care", label: "Dental & Oral Surgery" },
  { value: "ophthalmology-cataract", label: "Ophthalmology & Cataract" },
  { value: "general-medicine-opd", label: "General Medicine OPD" },
];

const SPECIALTY_LABEL: Record<string, string> = Object.fromEntries(
  SPECIALTY_OPTIONS.map((o) => [o.value, o.label]),
);

const PROHIBITED_TERMS: ReadonlyArray<{ term: string; pattern: RegExp }> = [
  { term: "best", pattern: /\bbest\b/i },
  { term: "#1 / number one", pattern: /(?:#1|\bnumber\s+one\b|\bno\.?\s*1\b)/i },
  { term: "guaranteed cure", pattern: /\bguaranteed?\s+(?:cure|results?)\b/i },
  { term: "100% cure", pattern: /\b100%\s*(?:cure|success|safe)\b/i },
  { term: "miracle", pattern: /\bmiracle\b/i },
];

/** Draft values produced by the Local SEO & AI discovery generator for one service x locality page. */
export interface LocalSeoDraft {
  slug: string;
  title: string;
  description: string;
  keywords: string;
}

/** Converts arbitrary locality text into a lowercase URL-safe slug segment. */
export function slugifySegment(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Detects superlatives or cure claims that violate medical advertising ethics guidelines. */
export function findEthicalAdViolations(text: string): string[] {
  const hits: string[] = [];
  for (const rule of PROHIBITED_TERMS) {
    if (rule.pattern.test(text)) hits.push(rule.term);
  }
  return hits;
}

/** Builds a factual service-by-locality SEO page template optimized for long-tail search and AI answers. */
export function buildLocalSeoDraft(input: {
  specialty: string;
  locality: string;
  clinicName: string;
}): LocalSeoDraft {
  const label = SPECIALTY_LABEL[input.specialty] ?? "General Medicine OPD";
  const area = input.locality.trim() || "Central District";
  const clinic = input.clinicName.trim() || "City Hospital";
  const areaSlug = slugifySegment(area) || "main-branch";
  const slug = `${input.specialty}-${areaSlug}`;
  const rawTitle = `${label} in ${area} | ${clinic}`;
  const title = rawTitle.length <= 60 ? rawTitle : `${label} in ${area}`.slice(0, 60);
  const description =
    `Factual OPD timings, specialist qualifications, insurance desk info and direct appointment booking for ${label} at ${clinic} in ${area}.`.slice(
      0,
      158,
    );
  const keywords = [
    label.toLowerCase(),
    area.toLowerCase(),
    clinic.toLowerCase(),
    "opd timings",
    "appointment booking",
  ].join(", ");
  return { slug, title, description, keywords };
}

/**
 * Interactive Service x Locality SEO generator for hospital microsites.
 * Builds factual, ethics-checked page metadata ready for Google Maps and AI search discovery.
 */
export function LocalSeoPageGenerator({
  onApplyDraft,
}: {
  onApplyDraft: (draft: LocalSeoDraft) => void;
}) {
  const [specialty, setSpecialty] = useState("orthopedics-knee-pain");
  const [locality, setLocality] = useState("Downtown");
  const [clinicName, setClinicName] = useState("City Care Hospital");

  const draft = buildLocalSeoDraft({ specialty, locality, clinicName });
  const violations = findEthicalAdViolations(`${draft.title} ${draft.description}`);

  return (
    <Card withBorder padding="md">
      <Stack gap="xs">
        <Group justify="space-between" wrap="wrap" gap="xs">
          <Group gap={6}>
            <IconSparkles size={16} />
            <Text size="sm" fw={700}>
              Local SEO & AI Discovery Page Generator
            </Text>
          </Group>
          <Badge
            size="xs"
            tone={violations.length === 0 ? "success" : "warning"}
            leftSection={
              violations.length === 0 ? (
                <IconShieldCheck size={16} />
              ) : (
                <IconAlertTriangle size={16} />
              )
            }
          >
            {violations.length === 0 ? "Factual · Ethics Checked" : "Remove superlatives"}
          </Badge>
        </Group>

        <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="xs">
          <Select
            size="md"
            label="Service / Condition"
            aria-label="Service / Condition"
            data={SPECIALTY_OPTIONS}
            value={specialty}
            onChange={(v) => setSpecialty(v ?? "orthopedics-knee-pain")}
            allowDeselect={false}
          />
          <Input
            size="md"
            label="City / Locality"
            aria-label="City / Locality"
            value={locality}
            onChange={(e) => setLocality(e.currentTarget.value)}
            placeholder="e.g. Downtown, Westside"
          />
          <Input
            size="md"
            label="Hospital / Branch Name"
            aria-label="Hospital / Branch Name"
            value={clinicName}
            onChange={(e) => setClinicName(e.currentTarget.value)}
            placeholder="e.g. City Care Hospital"
          />
        </SimpleGrid>

        {violations.length > 0 && (
          <Alert tone="warning" title="Medical advertising ethics check">
            {`Remove promotional claims (${violations.join(", ")}) from the branch name or locality.`}
          </Alert>
        )}

        <Group justify="space-between" align="center" wrap="wrap" gap="xs">
          <Text size="xs" c="dimmed" ff="monospace">
            {`/${draft.slug} · ${draft.title.length}/60 chars`}
          </Text>
          <Button
            size="md"
            tone="primary"
            disabled={violations.length > 0}
            onClick={() => onApplyDraft(draft)}
          >
            Fill SEO Form
          </Button>
        </Group>
      </Stack>
    </Card>
  );
}
