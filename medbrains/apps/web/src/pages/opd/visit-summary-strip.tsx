import { Group, Skeleton, Text } from "@mantine/core";
import { useHasAllPermissions, useHasPermission } from "@medbrains/stores";
import type { MrdDigitalSummary, PatientAllergy, Vital } from "@medbrains/types";
import { P } from "@medbrains/types";
import {
  IconAlertTriangle,
  IconHeartbeat,
  IconPill,
  IconStethoscope,
  type TablerIcon,
} from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Badge, Button, Card } from "@/components/ui";
import { opdService } from "@/services/opd.service";
import { OpdVisitAiBriefBar } from "./OpdVisitAiBriefBar";
import { VitalChips } from "./vital-chip";
import { computeNews2Summary } from "./vitals-thresholds";

/** How many names a part lists before "+N more": the strip stays one or two lines. */
const SHOWN = 3;

/** The parts of a query a strip part needs to tell loading, failure and data apart. */
interface PartQuery<T> {
  data: T | undefined;
  isError: boolean;
  refetch: () => unknown;
}

interface PartProps<T> {
  label: string;
  icon: TablerIcon;
  query: PartQuery<T>;
  /** Said in place of the data when the read failed; never "none". */
  failed: string;
  children: (data: T) => ReactNode;
}

/**
 * The answers to "anything dangerous?" above every tab of the OPD visit:
 * allergies by name and severity, this visit's out-of-range vitals, recent
 * diagnoses and current medicines. Each part reads on the permission its
 * endpoint enforces (rule 8) and fails on its own, never as empty (rule 6).
 */
export function VisitSummaryStrip(props: { encounterId: string; patientId: string }) {
  const { encounterId, patientId } = props;
  const canViewPatient = useHasPermission(P.PATIENTS.VIEW);
  const canListVitals = useHasPermission(P.OPD.VITALS_LIST);
  const canReadSummary = useHasAllPermissions([P.OPD.DIAGNOSES_LIST, P.PATIENTS.VIEW]);
  // Same keys as the visit's other readers, so the strip adds no request.
  const allergies = useQuery({
    queryKey: ["patient-allergies", patientId],
    queryFn: () => opdService.listPatientAllergies(patientId),
    enabled: canViewPatient,
  });
  const vitals = useQuery({
    queryKey: ["vitals", encounterId],
    queryFn: () => opdService.listVitals(encounterId),
    enabled: canListVitals,
  });
  const summary = useQuery({
    queryKey: ["visit-digital-summary", encounterId],
    queryFn: () => opdService.getVisitDigitalSummary(encounterId),
    enabled: canReadSummary,
    staleTime: 300_000,
  });
  if (!canViewPatient && !canListVitals) return null;
  return (
    <Card padding="xs" pattern={false} flex="none">
      <Group gap="lg" wrap="wrap" role="region" aria-label="Visit summary">
        {canViewPatient && (
          <Part
            label="Allergies"
            icon={IconAlertTriangle}
            query={allergies}
            failed="Couldn't load allergies. Check before prescribing"
          >
            {(data) => <AllergyBadges allergies={data} />}
          </Part>
        )}
        {canListVitals && (
          <Part label="Vitals" icon={IconHeartbeat} query={vitals} failed="Couldn't load vitals">
            {(data) => <FlaggedVitals vitals={data} />}
          </Part>
        )}
        {canReadSummary && <SummaryParts query={summary} />}
        {canViewPatient && <OpdVisitAiBriefBar patientId={patientId} />}
      </Group>
    </Card>
  );
}

/** One labelled part: a skeleton while it loads, its own fault with retry, else its data. */
function Part<T>({ label, icon: Icon, query, failed, children }: PartProps<T>) {
  let body: ReactNode;
  if (query.isError) {
    body = (
      <Group gap={4} role="alert">
        <Badge tone="danger" variant="filled" leftSection={<IconAlertTriangle size={16} />}>
          {failed}
        </Badge>
        <Button tone="secondary" size="xs" onClick={() => void query.refetch()}>
          Retry
        </Button>
      </Group>
    );
  } else if (query.data === undefined) {
    body = <Skeleton height={20} width={96} />;
  } else {
    body = children(query.data);
  }
  return (
    <Group gap={6} wrap="wrap" align="center">
      <Group gap={4} wrap="nowrap">
        <Icon size={16} aria-hidden="true" />
        <Text size="xs" fw={700}>
          {label}
        </Text>
      </Group>
      {body}
    </Group>
  );
}

/** Active allergies by name and severity in words; a severe one is a filled badge. */
function AllergyBadges({ allergies }: { allergies: PatientAllergy[] }) {
  const active = allergies.filter((a) => a.is_active);
  if (active.length === 0) return <Muted>None recorded</Muted>;
  return active.map((a) => (
    <Badge
      key={a.id}
      tone="danger"
      variant={a.severity === "severe" || a.severity === "life_threatening" ? "filled" : "light"}
    >
      {`${a.allergen_name}${a.severity ? ` · ${a.severity.replace("_", " ")}` : ""}`}
    </Badge>
  ));
}

/** The visit's latest reading, NEWS2 escalation badge, and out-of-range values with time. */
function FlaggedVitals({ vitals }: { vitals: Vital[] }) {
  if (vitals.length === 0) return <Muted>No vitals yet</Muted>;
  const latest = vitals.reduce((a, b) => (b.recorded_at > a.recorded_at ? b : a));
  const news2 = computeNews2Summary(latest);
  const time = new Date(latest.recorded_at).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <>
      {news2 && (news2.score > 0 || news2.singleRed) && (
        <Badge tone={news2.tone} variant={news2.risk === "high" ? "filled" : "light"}>
          {news2.label}
        </Badge>
      )}
      <VitalChips vitals={latest} abnormalOnly empty={<Muted>All in range</Muted>} />
      <Muted>at {time}</Muted>
    </>
  );
}

/** Diagnoses and current medicines: one read, so one fault between them. */
function SummaryParts({ query }: { query: PartQuery<MrdDigitalSummary> }) {
  const failed = "Couldn't load the record summary";
  return (
    <>
      <Part label="Diagnoses" icon={IconStethoscope} query={query} failed={failed}>
        {(d) => (
          <Names
            names={d.diagnoses.items.map((x) => x.description)}
            more={d.diagnoses.more}
            empty={
              d.diagnoses_withheld === null
                ? "None"
                : `${d.diagnoses_withheld} withheld for your role`
            }
          />
        )}
      </Part>
      <Part label="Current medicines" icon={IconPill} query={query} failed={failed}>
        {(d) => (
          <Names
            names={d.medicines.items.map((m) => `${m.drug_name} ${m.dosage} ${m.frequency}`)}
            more={d.medicines.more}
            empty="None in 90 days"
          />
        )}
      </Part>
    </>
  );
}

/** The first few names, then how many more the list and the server left out. */
function Names({ names, more, empty }: { names: string[]; more: number; empty: string }) {
  if (names.length === 0) return <Muted>{empty}</Muted>;
  const hidden = Math.max(0, names.length - SHOWN) + more;
  return (
    <Text size="xs">
      {names.slice(0, SHOWN).join(", ")}
      {hidden > 0 ? ` +${hidden} more` : ""}
    </Text>
  );
}

/** Secondary text in the strip: an empty state or a timestamp. */
function Muted({ children }: { children: ReactNode }) {
  return (
    <Text size="xs" c="dimmed">
      {children}
    </Text>
  );
}
