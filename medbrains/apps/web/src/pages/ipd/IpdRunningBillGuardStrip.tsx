import { Group, SimpleGrid, Stack, Text } from "@mantine/core";
import type { BillingSummaryResponse, EstimatedCostResponse, Receipt } from "@medbrains/types";
import { IconAlertTriangle, IconShieldCheck, IconWallet } from "@tabler/icons-react";
import { Alert, Badge, Card } from "@/components/ui";

export type RunningBillGuardStatus =
  | "covered"
  | "deposit_low"
  | "threshold_exceeded"
  | "leakage_warning";

export interface RunningBillEvaluation {
  totalCharges: number;
  totalAdvances: number;
  netPayable: number;
  coveragePct: number;
  status: RunningBillGuardStatus;
  message: string;
}

/**
 * Pure deterministic running-bill evaluator matching `medbrains-core/src/agentic_billing.rs`.
 * Detects threshold breaches, low deposit coverage, and suspected unposted room/nursing leakage.
 */
export function evaluateRunningBillStatus(input: {
  totalCharges: number;
  totalAdvances: number;
  estimatedTotal?: number;
  alertThreshold?: number | null;
}): RunningBillEvaluation {
  const totalCharges = Math.max(0, Number(input.totalCharges) || 0);
  const totalAdvances = Math.max(0, Number(input.totalAdvances) || 0);
  const netPayable = Math.max(0, Math.round((totalCharges - totalAdvances) * 100) / 100);
  const coveragePct =
    totalCharges > 0 ? Math.min(100, Math.round((totalAdvances / totalCharges) * 100)) : 100;

  if (input.alertThreshold && input.alertThreshold > 0 && totalCharges > input.alertThreshold) {
    return {
      totalCharges,
      totalAdvances,
      netPayable,
      coveragePct,
      status: "threshold_exceeded",
      message: `Running charges (${totalCharges.toFixed(2)}) exceed the admission alert threshold (${input.alertThreshold.toFixed(2)}). Collect an interim deposit before further high-value procedures.`,
    };
  }
  if (
    input.estimatedTotal &&
    input.estimatedTotal > 0 &&
    totalCharges < input.estimatedTotal * 0.5
  ) {
    return {
      totalCharges,
      totalAdvances,
      netPayable,
      coveragePct,
      status: "leakage_warning",
      message: `Billed charges (${totalCharges.toFixed(2)}) are below 50% of estimated stay cost (${input.estimatedTotal.toFixed(2)}). Verify room, nursing, and OT postings to prevent discharge leakage.`,
    };
  }
  if (totalCharges > 0 && netPayable > 0 && coveragePct < 80) {
    return {
      totalCharges,
      totalAdvances,
      netPayable,
      coveragePct,
      status: "deposit_low",
      message: `Advance deposit covers ${coveragePct}% of current charges. Request an interim top-up of ${netPayable.toFixed(2)} to avoid discharge delay.`,
    };
  }
  return {
    totalCharges,
    totalAdvances,
    netPayable,
    coveragePct,
    status: "covered",
    message: "Advance deposits cover the current inpatient running bill.",
  };
}

/** Sums numeric receipt amounts safely across admission advance records. */
export function sumAdvanceReceipts(advances?: readonly Receipt[] | null): number {
  if (!advances) return 0;
  let total = 0;
  for (const r of advances) {
    const val = Number(r.amount);
    if (Number.isFinite(val) && val > 0) total += val;
  }
  return Math.round(total * 100) / 100;
}

const STATUS_META: Record<
  RunningBillGuardStatus,
  { badge: string; tone: "success" | "warning" | "danger" }
> = {
  covered: { badge: "Covered", tone: "success" },
  deposit_low: { badge: "Top-Up Needed", tone: "warning" },
  leakage_warning: { badge: "Check Leakage", tone: "warning" },
  threshold_exceeded: { badge: "Threshold Exceeded", tone: "danger" },
};

/**
 * Unified IPD running-bill coverage & revenue-leakage guard strip.
 * Gives admission and billing desks an instant 4-number snapshot plus actionable alerts.
 */
export function IpdRunningBillGuardStrip({
  billing,
  cost,
  advances,
  alertThreshold,
}: {
  billing?: BillingSummaryResponse;
  cost?: EstimatedCostResponse;
  advances?: Receipt[];
  alertThreshold?: number | null;
}) {
  if (!billing && !cost) return null;
  const evalResult = evaluateRunningBillStatus({
    totalCharges: billing?.total_charges ?? 0,
    totalAdvances: sumAdvanceReceipts(advances),
    estimatedTotal: cost ? Number(cost.total_estimated) : undefined,
    alertThreshold,
  });
  const meta = STATUS_META[evalResult.status];

  return (
    <Card withBorder padding="sm">
      <Stack gap="xs">
        <Group justify="space-between" wrap="wrap" gap="xs">
          <Group gap={6}>
            <IconWallet size={16} />
            <Text size="xs" fw={700}>
              Running Bill &amp; Leakage Guard
            </Text>
          </Group>
          <Badge size="xs" tone={meta.tone}>
            {meta.badge}
          </Badge>
        </Group>

        <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="xs">
          <Stack gap={0}>
            <Text size="xs" c="dimmed">
              Billed Charges
            </Text>
            <Text size="sm" fw={700} ff="monospace">
              {evalResult.totalCharges.toFixed(2)}
            </Text>
          </Stack>
          <Stack gap={0}>
            <Text size="xs" c="dimmed">
              Advances Held
            </Text>
            <Text size="sm" fw={700} ff="monospace">
              {evalResult.totalAdvances.toFixed(2)}
            </Text>
          </Stack>
          <Stack gap={0}>
            <Text size="xs" c="dimmed">
              Net Payable
            </Text>
            <Text size="sm" fw={700} ff="monospace">
              {evalResult.netPayable.toFixed(2)}
            </Text>
          </Stack>
          <Stack gap={0}>
            <Text size="xs" c="dimmed">
              Deposit Coverage
            </Text>
            <Text size="sm" fw={700} ff="monospace">
              {`${evalResult.coveragePct}%`}
            </Text>
          </Stack>
        </SimpleGrid>

        {evalResult.status !== "covered" ? (
          <Alert
            tone={meta.tone === "danger" ? "danger" : "warning"}
            icon={<IconAlertTriangle size={16} />}
          >
            {evalResult.message}
          </Alert>
        ) : (
          <Group gap={6}>
            <IconShieldCheck size={16} />
            <Text size="xs" c="dimmed">
              {evalResult.message}
            </Text>
          </Group>
        )}
      </Stack>
    </Card>
  );
}
