import { Group, Stack, Text } from "@mantine/core";
import { useLocaleStore } from "@medbrains/stores";
import { IconAlertTriangle, IconPill, IconShieldCheck, IconShieldLock } from "@tabler/icons-react";
import { Alert, Badge, Card } from "@/components/ui";
import { classifyBatchExpiry, type PosCheckoutLine } from "./pos-checkout";

export interface BasketComplianceSummary {
  controlledDrugs: string[];
  h1RegisterDrugs: string[];
  scheduleHDrugs: string[];
  shortageDrugs: string[];
  mrpViolations: string[];
  expiredDrugs: string[];
  nearExpiryDrugs: string[];
}

const HARD_LOCKED_SCHEDULES = new Set(["X", "NDPS"]);

/**
 * Classifies one basket line's statutory schedule into the compliance summary buckets.
 */
function classifyLineSchedule(line: PosCheckoutLine, summary: BasketComplianceSummary): void {
  const sched = (line.schedule ?? "").toUpperCase();
  if (line.isControlled || HARD_LOCKED_SCHEDULES.has(sched)) {
    summary.controlledDrugs.push(line.drugName);
  } else if (sched === "H1") {
    summary.h1RegisterDrugs.push(line.drugName);
  } else if (sched === "H") {
    summary.scheduleHDrugs.push(line.drugName);
  }
}

/**
 * Classifies one basket line's FEFO stock, MRP ceiling, and batch expiry status.
 */
function classifyLineStockAndExpiry(
  line: PosCheckoutLine,
  now: Date,
  summary: BasketComplianceSummary,
  timeZone?: string,
): void {
  if (line.stock != null && line.quantity > line.stock) {
    summary.shortageDrugs.push(`${line.drugName} (${line.quantity} req / ${line.stock} avail)`);
  }
  if (line.mrp != null && line.mrp > 0 && line.unitPrice > line.mrp + 1e-9) {
    summary.mrpViolations.push(`${line.drugName} (> MRP ${line.mrp.toFixed(2)})`);
  }
  const exp = classifyBatchExpiry(line.expiryDate, now, timeZone);
  if (exp.status === "expired") {
    summary.expiredDrugs.push(`${line.drugName} (${line.expiryDate})`);
  } else if (exp.status === "near_expiry" && exp.daysLeft !== null) {
    summary.nearExpiryDrugs.push(`${line.drugName} (${exp.daysLeft}d left)`);
  }
}

/**
 * Classifies a POS pharmacy basket against FEFO stock, batch expiry, MRP ceiling, and
 * Drugs & Cosmetics / NDPS Act schedule locks (matching `agentic_pharmacy.rs`).
 */
export function classifyBasketCompliance(
  lines: readonly PosCheckoutLine[],
  now: Date = new Date(),
  timeZone?: string,
): BasketComplianceSummary {
  const summary: BasketComplianceSummary = {
    controlledDrugs: [],
    h1RegisterDrugs: [],
    scheduleHDrugs: [],
    shortageDrugs: [],
    mrpViolations: [],
    expiredDrugs: [],
    nearExpiryDrugs: [],
  };
  for (const line of lines) {
    classifyLineSchedule(line, summary);
    classifyLineStockAndExpiry(line, now, summary, timeZone);
  }
  return summary;
}

/**
 * Formats the combined warning copy for FEFO stock shortage, near-expiry, and MRP guardrails.
 */
function formatGuardrailWarning(summary: BasketComplianceSummary): string {
  const parts: string[] = [];
  if (summary.shortageDrugs.length > 0) {
    parts.push(`Insufficient FEFO stock: ${summary.shortageDrugs.join(", ")}.`);
  }
  if (summary.nearExpiryDrugs.length > 0) {
    parts.push(`Near-expiry FEFO batch (<=30d): ${summary.nearExpiryDrugs.join(", ")}.`);
  }
  if (summary.mrpViolations.length > 0) {
    parts.push(`Price above batch MRP: ${summary.mrpViolations.join(", ")}.`);
  }
  return parts.join(" ");
}

/**
 * Renders the compact FEFO, schedule, expiry, and hard-lock badge cluster for the counter strip.
 */
function CounterSafetyBadges({ summary }: { summary: BasketComplianceSummary }) {
  const hardLockCount = summary.controlledDrugs.length + summary.expiredDrugs.length;
  return (
    <Group gap={6} wrap="wrap">
      <Badge size="xs" tone="success" leftSection={<IconShieldCheck size={16} />}>
        FEFO Auto-Batch
      </Badge>
      {summary.h1RegisterDrugs.length > 0 && (
        <Badge size="xs" tone="warning">
          {`Schedule H1 Register (${summary.h1RegisterDrugs.length})`}
        </Badge>
      )}
      {summary.scheduleHDrugs.length > 0 && (
        <Badge size="xs" tone="primary">
          {`Schedule H Rx (${summary.scheduleHDrugs.length})`}
        </Badge>
      )}
      {summary.nearExpiryDrugs.length > 0 && (
        <Badge size="xs" tone="warning">
          {`Near Expiry (${summary.nearExpiryDrugs.length})`}
        </Badge>
      )}
      {hardLockCount > 0 && (
        <Badge size="xs" tone="danger" leftSection={<IconShieldLock size={16} />}>
          {`Hard Lock (${hardLockCount})`}
        </Badge>
      )}
    </Group>
  );
}

/**
 * Live FEFO, Batch-Expiry & Statutory Schedule compliance strip shown above Pharmacy POS checkout.
 * Surfaces Schedule X/NDPS hard locks, expired-batch blocks, near-expiry warnings, Schedule H1
 * register requirements, FEFO stock shortages, and MRP ceiling violations before payment.
 */
export function PharmacyCounterSafetyStrip({
  lines,
  timeZone,
}: {
  lines: readonly PosCheckoutLine[];
  timeZone?: string;
}) {
  const storeTimeZone = useLocaleStore((s) => s.config.timezone);
  if (lines.length === 0) return null;
  const summary = classifyBasketCompliance(lines, new Date(), timeZone ?? storeTimeZone);
  const warningText = formatGuardrailWarning(summary);

  return (
    <Card withBorder padding="xs">
      <Stack gap="xs">
        <Group justify="space-between" wrap="wrap" gap="xs">
          <Group gap={6}>
            <IconPill size={16} />
            <Text size="xs" fw={700}>
              Counter FEFO &amp; Schedule Guard
            </Text>
          </Group>
          <CounterSafetyBadges summary={summary} />
        </Group>

        {summary.controlledDrugs.length > 0 && (
          <Alert
            tone="danger"
            icon={<IconShieldLock size={16} />}
            title="Controlled Substance Hard Lock (Schedule X / NDPS)"
          >
            {`${summary.controlledDrugs.join(", ")} cannot be billed at the walk-in counter. Dispense from the verified Rx Queue with dual-register documentation.`}
          </Alert>
        )}

        {summary.expiredDrugs.length > 0 && (
          <Alert tone="danger" icon={<IconShieldLock size={16} />} title="Expired Batch Hard Block">
            {`${summary.expiredDrugs.join(", ")} cannot be dispensed. Remove from counter basket and quarantine stock.`}
          </Alert>
        )}

        {warningText.length > 0 && (
          <Alert
            tone="warning"
            icon={<IconAlertTriangle size={16} />}
            title="FEFO Stock, Expiry, or MRP Guardrail Triggered"
          >
            {warningText}
          </Alert>
        )}
      </Stack>
    </Card>
  );
}
