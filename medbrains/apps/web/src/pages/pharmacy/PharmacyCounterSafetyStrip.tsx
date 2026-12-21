import { Group, Stack, Text } from "@mantine/core";
import { IconAlertTriangle, IconPill, IconShieldCheck, IconShieldLock } from "@tabler/icons-react";
import { Alert, Badge, Card } from "@/components/ui";
import type { PosCheckoutLine } from "./pos-checkout";

export interface BasketComplianceSummary {
  controlledDrugs: string[];
  h1RegisterDrugs: string[];
  scheduleHDrugs: string[];
  shortageDrugs: string[];
  mrpViolations: string[];
}

const HARD_LOCKED_SCHEDULES = new Set(["X", "NDPS"]);

/**
 * Classifies a POS pharmacy basket against FEFO stock, MRP ceiling, and
 * Drugs & Cosmetics / NDPS Act schedule locks (matching `agentic_pharmacy.rs`).
 */
export function classifyBasketCompliance(
  lines: readonly PosCheckoutLine[],
): BasketComplianceSummary {
  const controlledDrugs: string[] = [];
  const h1RegisterDrugs: string[] = [];
  const scheduleHDrugs: string[] = [];
  const shortageDrugs: string[] = [];
  const mrpViolations: string[] = [];

  for (const line of lines) {
    const sched = (line.schedule ?? "").toUpperCase();
    if (line.isControlled || HARD_LOCKED_SCHEDULES.has(sched)) {
      controlledDrugs.push(line.drugName);
    } else if (sched === "H1") {
      h1RegisterDrugs.push(line.drugName);
    } else if (sched === "H") {
      scheduleHDrugs.push(line.drugName);
    }
    if (line.stock != null && line.quantity > line.stock) {
      shortageDrugs.push(`${line.drugName} (${line.quantity} req / ${line.stock} avail)`);
    }
    if (line.mrp != null && line.mrp > 0 && line.unitPrice > line.mrp + 1e-9) {
      mrpViolations.push(`${line.drugName} (> MRP ${line.mrp.toFixed(2)})`);
    }
  }
  return { controlledDrugs, h1RegisterDrugs, scheduleHDrugs, shortageDrugs, mrpViolations };
}

/**
 * Live FEFO & Statutory Schedule compliance strip shown above Pharmacy POS checkout.
 * Surfaces Schedule X/NDPS hard locks, Schedule H1 register requirements, FEFO stock shortages,
 * and MRP ceiling violations before the cashier attempts payment.
 */
export function PharmacyCounterSafetyStrip({ lines }: { lines: readonly PosCheckoutLine[] }) {
  if (lines.length === 0) return null;
  const summary = classifyBasketCompliance(lines);
  const hasHardLock = summary.controlledDrugs.length > 0;
  const hasStockOrMrp = summary.shortageDrugs.length > 0 || summary.mrpViolations.length > 0;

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
            {hasHardLock && (
              <Badge size="xs" tone="danger" leftSection={<IconShieldLock size={16} />}>
                {`Hard Lock (${summary.controlledDrugs.length})`}
              </Badge>
            )}
          </Group>
        </Group>

        {hasHardLock && (
          <Alert
            tone="danger"
            icon={<IconShieldLock size={16} />}
            title="Controlled Substance Hard Lock (Schedule X / NDPS)"
          >
            {`${summary.controlledDrugs.join(", ")} cannot be billed at the walk-in counter. Dispense from the verified Rx Queue with dual-register documentation.`}
          </Alert>
        )}

        {hasStockOrMrp && (
          <Alert
            tone="warning"
            icon={<IconAlertTriangle size={16} />}
            title="FEFO Stock or MRP Guardrail Triggered"
          >
            {[
              summary.shortageDrugs.length > 0
                ? `Insufficient FEFO stock: ${summary.shortageDrugs.join(", ")}.`
                : null,
              summary.mrpViolations.length > 0
                ? `Price above batch MRP: ${summary.mrpViolations.join(", ")}.`
                : null,
            ]
              .filter(Boolean)
              .join(" ")}
          </Alert>
        )}
      </Stack>
    </Card>
  );
}
