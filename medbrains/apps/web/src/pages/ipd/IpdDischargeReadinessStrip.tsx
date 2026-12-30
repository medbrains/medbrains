import { Checkbox, Group, Stack, Text } from "@mantine/core";
import type { DischargeType, IpdDischargeChecklist } from "@medbrains/types";
import {
  IconAlertTriangle,
  IconClipboardCheck,
  IconInfoCircle,
  IconShieldCheck,
} from "@tabler/icons-react";
import { Alert, Badge, Card } from "@/components/ui";

/** Summary of NABH discharge checklist progress across an IPD admission. */
export interface DischargeReadinessSummary {
  total: number;
  completed: number;
  pending: number;
  notApplicable: number;
  readyPct: number;
  pendingLabels: string[];
}

/** Statutory or medico-legal notice triggered by a non-normal discharge type. */
export interface StatutoryDischargeNotice {
  tone: "danger" | "info";
  title: string;
  detail: string;
}

/** Computes completion counts, percentage, and pending labels for an IPD discharge checklist. */
export function summarizeDischargeReadiness(
  items: readonly IpdDischargeChecklist[],
): DischargeReadinessSummary {
  let completed = 0;
  let pending = 0;
  let notApplicable = 0;
  const pendingLabels: string[] = [];
  for (const item of items) {
    if (item.status === "completed") completed += 1;
    else if (item.status === "not_applicable") notApplicable += 1;
    else {
      pending += 1;
      pendingLabels.push(item.item_label);
    }
  }
  const applicable = items.length - notApplicable;
  const readyPct =
    applicable === 0 ? (items.length > 0 ? 100 : 0) : Math.round((completed / applicable) * 100);
  return { total: items.length, completed, pending, notApplicable, readyPct, pendingLabels };
}

/** Returns the Indian medico-legal & NABH AAC.13/AAC.14 documentation notice for a discharge type. */
export function getStatutoryDischargeNotice(
  dischargeType: DischargeType,
): StatutoryDischargeNotice | null {
  if (dischargeType === "lama" || dischargeType === "dama") {
    return {
      tone: "danger",
      title: `${dischargeType.toUpperCase()} Informed Refusal Documentation Required`,
      detail:
        "Document clinical risks explained, obtain signed refusal consent from patient/attender, and record doctor countersignature.",
    };
  }
  if (dischargeType === "absconded") {
    return {
      tone: "danger",
      title: "Absconded Patient Protocol & Police Intimation",
      detail:
        "Notify Medical Superintendent and security desk, verify MLC status, and log police intimation time in discharge notes.",
    };
  }
  if (dischargeType === "deceased") {
    return {
      tone: "danger",
      title: "MCCD Form 4 & Death Summary Required",
      detail:
        "Confirm Medical Certification of Cause of Death (Form 4), death summary, and mortuary handover before releasing bed.",
    };
  }
  if (dischargeType === "referred") {
    return {
      tone: "info",
      title: "Inter-Facility Transfer Summary Required",
      detail:
        "Include stabilization vitals, treatment summary, pending investigations, and receiving facility handover details.",
    };
  }
  return null;
}

/** Renders the interactive discharge checklist rows with completion status badges. */
export function DischargeChecklistRows({
  items,
  canUpdate,
  isPending,
  onToggle,
}: {
  items: readonly IpdDischargeChecklist[];
  canUpdate: boolean;
  isPending: boolean;
  onToggle: (itemId: string, status: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <>
      <Text fw={600} size="sm">
        Discharge Checklist
      </Text>
      {items.map((it) => (
        <Group key={it.id} gap="xs">
          <Checkbox
            checked={it.status === "completed"}
            disabled={!canUpdate || isPending}
            size="xs"
            aria-label={it.item_label}
            onChange={(e) => onToggle(it.id, e.currentTarget.checked ? "completed" : "pending")}
          />
          <Text size="sm">{it.item_label}</Text>
          <Badge
            size="xs"
            tone={
              it.status === "completed"
                ? "success"
                : it.status === "not_applicable"
                  ? "neutral"
                  : "warning"
            }
          >
            {it.status}
          </Badge>
        </Group>
      ))}
    </>
  );
}

/**
 * Live NABH discharge readiness & statutory medico-legal guard strip for IPD Discharge.
 * Surfaces checklist completion, pending blockers, empty summary guidance, and LAMA/DAMA/Absconded/Deceased rules.
 */
export function IpdDischargeReadinessStrip({
  items,
  canViewChecklist,
  dischargeType,
  summaryText,
}: {
  items: readonly IpdDischargeChecklist[];
  canViewChecklist: boolean;
  dischargeType: DischargeType;
  summaryText: string;
}) {
  const readiness = summarizeDischargeReadiness(items);
  const statutory = getStatutoryDischargeNotice(dischargeType);
  const missingSummary = summaryText.trim().length === 0;

  return (
    <Card withBorder padding="sm">
      <Stack gap="xs">
        <Group justify="space-between" wrap="wrap" gap="xs">
          <Group gap={6}>
            <IconClipboardCheck size={16} />
            <Text size="xs" fw={700}>
              NABH Discharge Readiness &amp; Statutory Guard
            </Text>
          </Group>
          <Group gap={6} wrap="wrap">
            {canViewChecklist && readiness.total === 0 && (
              <Badge size="xs" tone="neutral">
                Checklist not started
              </Badge>
            )}
            {canViewChecklist && readiness.total > 0 && readiness.pending === 0 && (
              <Badge size="xs" tone="success" leftSection={<IconShieldCheck size={16} />}>
                {`Checklist ready (${readiness.readyPct}%)`}
              </Badge>
            )}
            {canViewChecklist && readiness.pending > 0 && (
              <Badge size="xs" tone="warning" leftSection={<IconAlertTriangle size={16} />}>
                {`${readiness.pending} pending (${readiness.readyPct}%)`}
              </Badge>
            )}
            {missingSummary && (
              <Badge size="xs" tone="warning">
                Summary note empty
              </Badge>
            )}
          </Group>
        </Group>

        {canViewChecklist && readiness.pending > 0 && (
          <Text size="xs" c="dimmed">
            {`Pending items: ${readiness.pendingLabels.slice(0, 3).join(", ")}${readiness.pending > 3 ? ` +${readiness.pending - 3} more` : ""}`}
          </Text>
        )}

        {statutory && (
          <Alert
            tone={statutory.tone}
            icon={
              statutory.tone === "danger" ? (
                <IconAlertTriangle size={16} />
              ) : (
                <IconInfoCircle size={16} />
              )
            }
            title={statutory.title}
          >
            {statutory.detail}
          </Alert>
        )}
      </Stack>
    </Card>
  );
}
