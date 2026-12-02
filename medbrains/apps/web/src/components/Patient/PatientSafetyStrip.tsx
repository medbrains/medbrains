import { Box, Group, Skeleton, Text } from "@mantine/core";
import type { PatientContext } from "@medbrains/types";
import { IconAlertTriangle } from "@tabler/icons-react";
import { PartErrorBoundary } from "@/components/PartErrorBoundary";
import { useProtectedFieldValue } from "@/components/PermissionedFieldValue";
import { DueChip } from "@/components/payments/collect/DueChip";
import { useCanCollect } from "@/components/payments/collect/use-dues";
import { Alert, Badge, type BadgeTone, Button, Card } from "@/components/ui";
import { usePatientContext } from "@/hooks/usePatientContext";

/** One allergy as the strip names it; `severity` is null when nobody recorded one. */
export interface NamedAllergy {
  substance: string;
  severity: string | null;
  reaction: string | null;
}

const DANGER_SEVERITIES = new Set(["severe", "life_threatening"]);

/**
 * Every allergy on the record, by name: the coded list first, then the
 * registration desk's free-text drug tags that the coded list does not
 * already name. Deduplicated case-insensitively, so "Penicillin" typed at the
 * desk and coded later shows once, with its severity.
 */
export function namedAllergies(context: PatientContext): NamedAllergy[] {
  const coded = context.known_allergies.map((a) => ({
    substance: a.substance,
    severity: a.severity === "unknown" ? null : a.severity,
    reaction: a.reaction,
  }));
  const seen = new Set(coded.map((a) => a.substance.trim().toLowerCase()));
  const tags = context.drug_allergies
    .filter((name) => !seen.has(name.trim().toLowerCase()))
    .map((substance) => ({ substance, severity: null, reaction: null }));
  return [...coded, ...tags];
}

/** "Penicillin — severe (rash)"; a missing severity is said, never guessed. */
function allergyText(allergy: NamedAllergy): string {
  const severity = allergy.severity?.replace(/_/g, "-") ?? "severity not recorded";
  const reaction = allergy.reaction ? ` (${allergy.reaction})` : "";
  return `${allergy.substance} — ${severity}${reaction}`;
}

/** Danger for severe and life-threatening, warning for the rest, unknown included. */
function allergyTone(severity: string | null): BadgeTone {
  return severity && DANGER_SEVERITIES.has(severity) ? "danger" : "warning";
}

/**
 * Named allergies, or "No known allergies", or the amber "Allergy status not
 * asked" (decision 9): nobody having asked is a medication-safety risk too,
 * so the strip nags rather than staying quiet.
 */
function AllergyPart({ context }: { context: PatientContext }) {
  const allergies = namedAllergies(context);
  if (allergies.length > 0) {
    return (
      <Group gap="xs" wrap="wrap">
        <Text size="sm" fw={600}>
          Allergies
        </Text>
        {allergies.map((a) => (
          <Badge
            key={a.substance}
            tone={allergyTone(a.severity)}
            size="lg"
            tt="none"
            leftSection={<IconAlertTriangle size={16} />}
          >
            {allergyText(a)}
          </Badge>
        ))}
      </Group>
    );
  }
  if (context.no_known_allergies) {
    return (
      <Badge tone="success" size="lg" tt="none">
        No known allergies
      </Badge>
    );
  }
  return (
    <Badge tone="warning" size="lg" tt="none" leftSection={<IconAlertTriangle size={16} />}>
      Allergy status not asked
    </Badge>
  );
}

/** Deceased and medico-legal: facts that change what anyone may do next. */
function FlagsPart({ context }: { context: PatientContext }) {
  return (
    <>
      {context.is_deceased && (
        <Badge tone="neutral" variant="filled" size="lg" tt="none">
          Deceased
        </Badge>
      )}
      {context.is_medico_legal && (
        <Badge tone="danger" variant="filled" size="lg" tt="none">
          {context.mlc_number ? `MLC ${context.mlc_number}` : "MLC"}
        </Badge>
      )}
    </>
  );
}

/** Each consent still waiting, by type, so the desk knows which form to bring. */
function ConsentPart({ context }: { context: PatientContext }) {
  return context.pending_consents.map((c) => (
    <Badge key={`${c.consent_type}-${c.status}`} tone="warning" size="lg" tt="none">
      Consent pending: {c.consent_type.replace(/_/g, " ")}
    </Badge>
  ));
}

/**
 * What the patient owes. A user who collects here gets the Collect chip, which
 * reads its own dues and says so when that read fails; anyone else sees the
 * balance through the `billing.amount` field class.
 */
function DuesPart({ context }: { context: PatientContext }) {
  const canCollect = useCanCollect();
  const balance = Number(context.outstanding_balance);
  const amount = useProtectedFieldValue({
    fieldCode: "billing.amount",
    value: balance,
    kind: "money",
  });
  if (canCollect) return <DueChip patientId={context.patient_id} />;
  if (!Number.isFinite(balance) || balance <= 0) return null;
  return (
    <Badge tone="warning" size="lg" tt="none">
      Dues {amount.displayValue}
    </Badge>
  );
}

/**
 * The record's safety strip, above every tab: named allergies, deceased, MLC,
 * pending consent and dues. One read (the patient context the header already
 * uses); each part sits in its own boundary, so one malformed part shows its
 * own fault and the others stay. A failed read says so — an empty strip would
 * read as "no allergies".
 */
export function PatientSafetyStrip({ patientId }: { patientId: string }) {
  const { data, isLoading, refetch } = usePatientContext(patientId);
  const retry = () => void refetch();
  if (isLoading) return <Skeleton height={44} />;
  if (!data) {
    return (
      <Alert tone="danger" title="Couldn't load safety alerts. Check allergies before prescribing">
        <Button tone="secondary" size="xs" onClick={retry}>
          Try again
        </Button>
      </Alert>
    );
  }
  return (
    <Box component="section" aria-label="Safety alerts">
      <Card withBorder padding="sm">
        <Group gap="sm" wrap="wrap" align="center">
          <PartErrorBoundary label="Allergies" onRetry={retry}>
            <AllergyPart context={data} />
          </PartErrorBoundary>
          <PartErrorBoundary label="Medico-legal status" onRetry={retry}>
            <FlagsPart context={data} />
          </PartErrorBoundary>
          <PartErrorBoundary label="Consent" onRetry={retry}>
            <ConsentPart context={data} />
          </PartErrorBoundary>
          <PartErrorBoundary label="Dues" onRetry={retry}>
            <DuesPart context={data} />
          </PartErrorBoundary>
        </Group>
      </Card>
    </Box>
  );
}
