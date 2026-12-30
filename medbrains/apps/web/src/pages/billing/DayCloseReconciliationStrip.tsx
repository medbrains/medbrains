import { Group, Stack, Text, TextInput } from "@mantine/core";
import type { DayEndClose } from "@medbrains/types";
import { IconAlertTriangle, IconScale, IconShieldCheck, IconShieldLock } from "@tabler/icons-react";
import { Alert, Badge, Card } from "@/components/ui";
import { money } from "./shared";

/** Aggregated reconciliation risk and maker-checker state across day-end closes. */
export interface DayClosePortfolioSummary {
  openCount: number;
  selfSubmittedOpenCount: number;
  discrepancyCount: number;
  netVariance: number;
}

/** Tender mix totals and rounded percentages for a live cashier shift tally. */
export interface DrawerSplitTotals {
  total: number;
  cashPct: number;
  cardPct: number;
  upiPct: number;
}

/** Computes open count, self-verify holds, discrepancy count, and net variance across shifts. */
export function summarizeDayClosePortfolio(
  closes: readonly DayEndClose[],
  viewerUserId?: string,
): DayClosePortfolioSummary {
  let openCount = 0;
  let selfSubmittedOpenCount = 0;
  let discrepancyCount = 0;
  let netVariance = 0;
  for (const row of closes) {
    const rowDiff =
      (Number(row.cash_difference) || 0) +
      (Number(row.card_difference) || 0) +
      (Number(row.upi_difference) || 0);
    if (row.status === "open") {
      openCount += 1;
      if (viewerUserId && row.cashier_id === viewerUserId) selfSubmittedOpenCount += 1;
    }
    if (row.status === "discrepancy" || Math.abs(rowDiff) > 0.005) {
      discrepancyCount += 1;
      netVariance += rowDiff;
    }
  }
  return {
    openCount,
    selfSubmittedOpenCount,
    discrepancyCount,
    netVariance: Math.round(netVariance * 100) / 100,
  };
}

/** Calculates combined Cash + Card + UPI drawer total and rounded tender split percentages. */
export function computeDrawerSplit(input: {
  cash: number;
  card: number;
  upi: number;
}): DrawerSplitTotals {
  const cash = Math.max(0, Number.isFinite(input.cash) ? input.cash : 0);
  const card = Math.max(0, Number.isFinite(input.card) ? input.card : 0);
  const upi = Math.max(0, Number.isFinite(input.upi) ? input.upi : 0);
  const total = Math.round((cash + card + upi) * 100) / 100;
  if (total <= 0) return { total: 0, cashPct: 0, cardPct: 0, upiPct: 0 };
  return {
    total,
    cashPct: Math.round((cash / total) * 100),
    cardPct: Math.round((card / total) * 100),
    upiPct: Math.round((upi / total) * 100),
  };
}

/** Renders the Close date, Counter, and Shift header inputs for a new day-end close. */
export function DayCloseShiftMetaRow(p: {
  closeDate: string;
  counterId: string;
  shift: string;
  onCloseDateChange: (v: string) => void;
  onCounterIdChange: (v: string) => void;
  onShiftChange: (v: string) => void;
}) {
  return (
    <Group grow>
      <TextInput
        label="Close date"
        type="date"
        value={p.closeDate}
        onChange={(e) => p.onCloseDateChange(e.currentTarget.value)}
      />
      <TextInput
        label="Counter"
        placeholder="e.g. OPD-1"
        value={p.counterId}
        onChange={(e) => p.onCounterIdChange(e.currentTarget.value)}
      />
      <TextInput
        label="Shift"
        placeholder="e.g. Morning"
        value={p.shift}
        onChange={(e) => p.onShiftChange(e.currentTarget.value)}
      />
    </Group>
  );
}

/**
 * Live shift reconciliation & variance guard strip for Billing Day Close.
 * Surfaces unresolved cash/card/UPI discrepancies, dual-verifier holds, and live drawer tender split.
 */
export function DayCloseReconciliationStrip({
  dayCloses,
  viewerUserId,
  draftTender,
}: {
  dayCloses: readonly DayEndClose[];
  viewerUserId?: string;
  draftTender?: { cash: number; card: number; upi: number } | null;
}) {
  const summary = summarizeDayClosePortfolio(dayCloses, viewerUserId);
  const split = draftTender ? computeDrawerSplit(draftTender) : null;
  if (dayCloses.length === 0 && !split) return null;

  return (
    <Card withBorder padding="sm">
      <Stack gap="xs">
        <Group justify="space-between" wrap="wrap" gap="xs">
          <Group gap={6}>
            <IconScale size={16} />
            <Text size="xs" fw={700}>
              Shift Reconciliation &amp; Variance Guard
            </Text>
          </Group>
          <Group gap={6} wrap="wrap">
            {summary.openCount > 0 && (
              <Badge size="xs" tone="primary">{`${summary.openCount} open`}</Badge>
            )}
            {summary.discrepancyCount > 0 ? (
              <Badge size="xs" tone="danger" leftSection={<IconAlertTriangle size={16} />}>
                {`${summary.discrepancyCount} variance`}
              </Badge>
            ) : (
              <Badge size="xs" tone="success" leftSection={<IconShieldCheck size={16} />}>
                Balanced
              </Badge>
            )}
            {summary.selfSubmittedOpenCount > 0 && (
              <Badge size="xs" tone="info" leftSection={<IconShieldLock size={16} />}>
                {`${summary.selfSubmittedOpenCount} awaiting 2nd verifier`}
              </Badge>
            )}
          </Group>
        </Group>
        {split && (
          <Text size="xs" c="dimmed" ff="monospace">
            {`Live drawer total: ${money(split.total)} · Cash ${split.cashPct}% · Card ${split.cardPct}% · UPI ${split.upiPct}%`}
          </Text>
        )}
        {summary.discrepancyCount > 0 && (
          <Alert
            tone="danger"
            icon={<IconAlertTriangle size={16} />}
            title="Cashier shift variance requires supervisor review"
          >
            {`${summary.discrepancyCount} shift(s) carry a net variance of ${summary.netVariance > 0 ? "+" : ""}${money(summary.netVariance)}. Document cause before signing off.`}
          </Alert>
        )}
      </Stack>
    </Card>
  );
}
