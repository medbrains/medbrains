/** Four-axis commercial pricing calculator panel with currency-agnostic taxes (CP-1d). */
import { zodResolver } from "@hookform/resolvers/zod";
import { Group, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import type { BrickState, PricingQuote } from "@medbrains/api/modules/control-plane";
import { type ControlPlaneQuoteFormValues, controlPlaneQuoteFormSchema } from "@medbrains/schemas";
import { useHasPermission } from "@medbrains/stores";
import { P } from "@medbrains/types";
import { IconCalculator } from "@tabler/icons-react";
import { useState } from "react";
import { type Control, Controller, type FieldErrors, useForm } from "react-hook-form";
import { Alert, Badge, Button, Card, Input, NumberField, Select, Table } from "@/components/ui";
import { CheckoutActivationCard } from "./checkout-card";
import { useCalculateQuoteMutation } from "./control-plane.queries";
import {
  CYCLE_OPTIONS,
  DEFAULT_QUOTE_VALUES,
  defaultCatalog,
  EDITION_OPTIONS,
  formatMinor,
} from "./pricing-catalog";

const QUOTE_TEXTS = [
  { name: "currency_code", label: "Currency (ISO-4217)" },
  { name: "tax_label", label: "Tax label" },
] as const;

const QUOTE_SELECTS = [
  { name: "edition", label: "Edition", data: EDITION_OPTIONS },
  { name: "billing_cycle", label: "Billing cycle", data: CYCLE_OPTIONS },
] as const;

const QUOTE_NUMBERS = [
  { name: "campuses", label: "Campuses", min: 1 },
  { name: "total_beds", label: "Total beds", min: 0 },
  { name: "clinical_seats", label: "Clinical seats", min: 1 },
  { name: "sms_units", label: "SMS units / cycle", min: 0 },
  { name: "whatsapp_units", label: "WhatsApp units / cycle", min: 0 },
  { name: "object_storage_gb", label: "Object storage (GB)", min: 0 },
  { name: "tax_rate_bps", label: "Tax rate (bps, 1800 = 18%)", min: 0, max: 10_000 },
] as const;

/** Renders currency, edition, billing cycle, capacity, metered, and declarative tax fields. */
function QuoteInputFields({
  control,
  errors,
}: {
  control: Control<ControlPlaneQuoteFormValues>;
  errors: FieldErrors<ControlPlaneQuoteFormValues>;
}) {
  return (
    <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
      {QUOTE_TEXTS.map(({ name, label }) => (
        <Controller
          key={name}
          name={name}
          control={control}
          render={({ field }) => <Input label={label} error={errors[name]?.message} {...field} />}
        />
      ))}
      {QUOTE_SELECTS.map(({ name, label, data }) => (
        <Controller
          key={name}
          name={name}
          control={control}
          render={({ field }) => (
            <Select
              label={label}
              data={[...data]}
              value={field.value}
              onChange={(v) => {
                if (v) field.onChange(v);
              }}
            />
          )}
        />
      ))}
      {QUOTE_NUMBERS.map((spec) => (
        <Controller
          key={spec.name}
          name={spec.name}
          control={control}
          render={({ field }) => (
            <NumberField
              label={spec.label}
              min={spec.min}
              max={"max" in spec ? spec.max : undefined}
              value={Number.isNaN(field.value) ? "" : field.value}
              onChange={(v) => field.onChange(v === "" ? Number.NaN : Number(v))}
              error={errors[spec.name]?.message}
            />
          )}
        />
      ))}
    </SimpleGrid>
  );
}

/** Renders itemized minor-unit line items, discounts, and final cycle total. */
function QuoteSummaryCard({ quote }: { quote: PricingQuote | null }) {
  /** Formats minor units in the active quote's currency. */
  const fmt = (minor: number) =>
    quote ? formatMinor(minor, quote.minor_unit_exponent, quote.currency_code) : "";
  return (
    <Card padding="md" withBorder data-testid="control-plane-quote">
      <Stack gap="sm">
        <Title order={4}>Itemized commercial summary</Title>
        {!quote ? (
          <Text size="sm" c="dimmed">
            Run the calculator to view minor-unit line items across all four pricing axes.
          </Text>
        ) : (
          <Stack gap="sm">
            <Table>
              <Table.Thead>
                <Table.Tr>
                  {["Axis", "Item", "Amount"].map((h) => (
                    <Table.Th key={h}>{h}</Table.Th>
                  ))}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {quote.items.map((item) => (
                  <Table.Tr key={`${item.axis}-${item.code}`}>
                    <Table.Td>{item.axis}</Table.Td>
                    <Table.Td>{item.code}</Table.Td>
                    <Table.Td>{fmt(item.amount_minor)}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
            <Group justify="space-between">
              <Text size="sm" c="dimmed">
                Discount applied
              </Text>
              <Badge tone="success">{fmt(quote.discount_minor)}</Badge>
            </Group>
            {quote.tax_lines.map((tax) => (
              <Group key={`${tax.label}-${tax.rate_bps}`} justify="space-between">
                <Text size="sm" c="dimmed">
                  {tax.label} ({(tax.rate_bps / 100).toFixed(2)}%)
                </Text>
                <Badge tone="neutral">{fmt(tax.amount_minor)}</Badge>
              </Group>
            ))}
            <Group justify="space-between">
              <Text fw={600}>Total ({quote.billing_cycle})</Text>
              <Badge tone="accent">{fmt(quote.total_minor)}</Badge>
            </Group>
          </Stack>
        )}
      </Stack>
    </Card>
  );
}

/** Calculates itemized 4-axis quotes with zero-billed statutory read-only archive bricks. */
export function PricingPanel({ defaultBricks }: { defaultBricks: string[] }) {
  const canQuote = useHasPermission(P.CONTROL_PLANE.PRICING_QUOTE);
  const quoteMutation = useCalculateQuoteMutation();
  const [quote, setQuote] = useState<PricingQuote | null>(null);
  const [quoteSeq, setQuoteSeq] = useState(0);
  const form = useForm<ControlPlaneQuoteFormValues>({
    resolver: zodResolver(controlPlaneQuoteFormSchema),
    defaultValues: DEFAULT_QUOTE_VALUES,
  });

  const brickIds = defaultBricks.length > 0 ? defaultBricks : ["opd", "pharmacy", "lab"];

  const submitQuote = form.handleSubmit((values) => {
    setQuote(null);
    const bricks: Record<string, BrickState> = Object.fromEntries(
      brickIds.map((b) => [b, "enabled" as const]),
    );
    const taxLabel = values.tax_label.trim();
    quoteMutation.mutate(
      {
        catalog: defaultCatalog(values.currency_code),
        request: {
          edition: values.edition,
          campuses: values.campuses,
          total_beds: values.total_beds,
          clinical_seats: values.clinical_seats,
          bricks,
          metered: {
            sms_units: values.sms_units,
            whatsapp_units: values.whatsapp_units,
            ai_tokens_thousands: 0,
            compose_api_thousands: 0,
            object_storage_gb: values.object_storage_gb,
            backup_storage_gb: 0,
          },
          billing_cycle: values.billing_cycle,
          tax_components: taxLabel ? [{ label: taxLabel, rate_bps: values.tax_rate_bps }] : [],
        },
      },
      {
        onSuccess: (res) => {
          setQuote(res);
          setQuoteSeq((n) => n + 1);
        },
        onError: () => setQuote(null),
      },
    );
  });

  return (
    <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md">
      <Card padding="md" withBorder>
        <form onSubmit={(e) => void submitQuote(e)}>
          <Stack gap="sm">
            <Group gap="xs">
              <IconCalculator size={20} />
              <Title order={4}>4-axis subscription quote</Title>
            </Group>
            <Text size="xs" c="dimmed">
              Illustrative catalog (AI, Compose API & backup meters = 0) · Bricks:{" "}
              {brickIds.join(", ")}
            </Text>
            <QuoteInputFields control={form.control} errors={form.formState.errors} />
            {quoteMutation.isError && (
              <Alert tone="danger" title="Quote calculation failed">
                {quoteMutation.error instanceof Error
                  ? quoteMutation.error.message
                  : "Retry quote."}
              </Alert>
            )}
            <Group justify="flex-end">
              <Button
                type="submit"
                tone="primary"
                loading={quoteMutation.isPending}
                disabled={!canQuote}
              >
                Calculate quote
              </Button>
            </Group>
          </Stack>
        </form>
      </Card>
      <Stack gap="md">
        <QuoteSummaryCard quote={quote} />
        {quote && <CheckoutActivationCard key={quoteSeq} quote={quote} />}
      </Stack>
    </SimpleGrid>
  );
}
