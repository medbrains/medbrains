/**
 * One pending record in the doctor's sign-off queue: Stitch Carbon row with
 * colored urgency rail, structured metadata badges, monospace UHID pill, and
 * unmistakable primary Sign / Approve / Substitute actions.
 */
import { Box, Group, Stack, Text } from "@mantine/core";
import type { PendingSignoffEntry } from "@medbrains/types";
import { IconAlertTriangle, IconSignature } from "@tabler/icons-react";
import { RefillDecision } from "@/components/Doctor/RefillDecision";
import { StoreSubstitutionDecision } from "@/components/Doctor/StoreSubstitutionDecision";
import { Badge, type BadgeTone, Button } from "@/components/ui";
import type { SignableTypes } from "@/hooks/useSignableTypes";
import { signoffAction, signoffLabel } from "./signoff-action";
import styles from "./signoffs.module.scss";

interface SignoffCardProps {
  item: PendingSignoffEntry;
  types: SignableTypes | undefined;
  onSign: (item: PendingSignoffEntry) => void;
}

/** Returns true when a pending signoff has breached medico-legal or countersign SLA. */
export function isSignoffOverdue(item: PendingSignoffEntry): boolean {
  const ageHours = (Date.now() - new Date(item.created_at).getTime()) / 3_600_000;
  return (
    (ageHours > 24 && item.legal_class === "medico_legal") ||
    Boolean(verbalCountersign(item)?.overdue)
  );
}

/** A pending record as a crisp Carbon queue row with urgency accent rail. */
export function SignoffCard({ item, types, onSign }: SignoffCardProps) {
  const ageHours = (Date.now() - new Date(item.created_at).getTime()) / 3_600_000;
  const isOverdueMl = ageHours > 24 && item.legal_class === "medico_legal";
  const countersign = verbalCountersign(item);
  const urgency =
    isOverdueMl || countersign?.overdue ? "overdue" : countersign ? "warning" : "normal";

  return (
    <Box className={styles.queueRow} data-urgency={urgency}>
      <Group justify="space-between" align="center" gap="md" wrap="nowrap">
        <Stack gap={4} style={{ flex: 1, minWidth: 0 }}>
          <Group gap={6} wrap="wrap">
            <Badge size="xs" tone="neutral">
              {signoffLabel(item.record_type, types)}
            </Badge>
            <Badge size="xs" tone={legalColor(item.legal_class)}>
              {item.legal_class.replace("_", " ")}
            </Badge>
            {isOverdueMl && (
              <Badge size="xs" tone="danger" leftSection={<IconAlertTriangle size={10} />}>
                Overdue
              </Badge>
            )}
            {countersign && (
              <Badge
                size="xs"
                tone={countersign.overdue ? "danger" : "warning"}
                leftSection={<IconAlertTriangle size={10} />}
              >
                {countersign.label}
              </Badge>
            )}
            {item.transcribed && (
              <Badge size="xs" tone="neutral">
                Nurse-transcribed
              </Badge>
            )}
            {item.risk_label && (
              <Badge size="xs" tone="warning" leftSection={<IconAlertTriangle size={10} />}>
                {item.risk_label}
              </Badge>
            )}
          </Group>

          <Group gap="xs" align="center" wrap="wrap">
            <Text size="sm" fw={700} lineClamp={1}>
              {item.patient_name || item.summary || `${item.record_id.slice(0, 8)}…`}
            </Text>
            {item.uhid && (
              <Text span className={styles.uhidPill}>
                {item.uhid}
              </Text>
            )}
          </Group>

          <Text size="xs" c="dimmed" lineClamp={1}>
            {item.summary || "No summary available"}
            {item.context ? ` · ${item.context}` : ""}
            {` · Created ${new Date(item.created_at).toLocaleString()} · ${Math.max(0, Math.round(ageHours))}h ago`}
          </Text>
        </Stack>
        <SignoffActionCell item={item} types={types} onSign={onSign} />
      </Group>
    </Box>
  );
}

/** The decision or primary Sign button for one entry; nothing for a non-signable type. */
function SignoffActionCell({
  item,
  types,
  onSign,
}: {
  item: PendingSignoffEntry;
  types: SignableTypes | undefined;
  onSign: (item: PendingSignoffEntry) => void;
}) {
  switch (signoffAction(item.record_type, types)) {
    case "refill":
      return <RefillDecision item={item} />;
    case "substitution":
      return <StoreSubstitutionDecision item={item} />;
    case "none":
      return null;
    case "sign":
      return (
        <Button
          tone="primary"
          size="sm"
          leftSection={<IconSignature size={15} />}
          onClick={() => onSign(item)}
        >
          Sign
        </Button>
      );
  }
}

/** Verbal/telephone order countersign status for a pending entry, if applicable. */
export function verbalCountersign(
  item: PendingSignoffEntry,
): { label: string; overdue: boolean } | null {
  if (item.order_mode !== "verbal" && item.order_mode !== "telephone") return null;
  const mode = item.order_mode === "telephone" ? "Telephone" : "Verbal";
  const dueMs = item.countersign_due_at ? new Date(item.countersign_due_at).getTime() : null;
  if (dueMs !== null && dueMs < Date.now()) {
    return { label: `${mode} order — countersign overdue`, overdue: true };
  }
  const by =
    dueMs !== null
      ? ` by ${new Date(dueMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
      : "";
  return { label: `${mode} order — countersign${by}`, overdue: false };
}

/** The badge tone for a record's legal class. */
function legalColor(legalClass: string): BadgeTone {
  switch (legalClass) {
    case "medico_legal":
      return "danger";
    case "statutory_export":
      return "warning";
    case "clinical":
      return "info";
    default:
      return "neutral";
  }
}
