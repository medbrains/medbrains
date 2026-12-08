/** Four-axis commercial pricing calculator panel with currency-agnostic taxes (CP-1d). */
import { zodResolver } from "@hookform/resolvers/zod";
import { Group, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import type { BrickState, PriceCatalog, PricingQuote } from "@medbrains/api/modules/control-plane";
import { type ControlPlaneQuoteFormValues, controlPlaneQuoteFormSchema } from "@medbrains/schemas";
import { useHasPermission } from "@medbrains/stores";
import { P } from "@medbrains/types";
import { IconCalculator } from "@tabler/icons-react";
import { useState } from "react";
import { type Control, Controller, type FieldErrors, useForm } from "react-hook-form";
import { Alert, Badge, Button, Card, Input, NumberField, Select, Table } from "@/components/ui";
import { useCalculateQuoteMutation } from "./control-plane.queries";

const EDITION_OPTIONS = [
  { value: "clinic_starter", label: "Clinic Starter" },
  { value: "multi_specialty_growth", label: "Multi-Specialty Growth" },
  { value: "tertiary_enterprise", label: "Tertiary Enterprise" },
  { value: "sovereign_air_gap", label: "Sovereign Air-Gap" },
] as const;

const CYCLE_OPTIONS = [
  { value: "monthly", label: "Monthly" },
  { value: "annual", label: "Annual (10% discount)" },
] as const;

/** Formats integer minor currency units into a decimal string using ISO currency code. */
function formatMinor(minor: number, exponent: number, currency: string): string {
  const divisor = 10 ** exponent;
  return `${currency} ${(minor / divisor).toFixed(exponent)}`;
}

/** Builds a baseline 4-axis price catalog in minor units for the requested ISO currency. */
function defaultCatalog(currencyCode: string): PriceCatalog {
  return {
    currency_code: currencyCode,
    minor_unit_exponent: 2,
    edition_base_minor: {
      clinic_starter: 15_000,
      multi_specialty_growth: 60_000,
      tertiary_enterprise: 150_000,
      sovereign_air_gap: 220_000,
    },
    default_brick_minor: 6_000,
    brick_overrides_minor: { pharmacy: 9_000, ipd: 10_000 },
    capacity_bands: [
      { up_to: 50, unit_price_minor: 500 },
      { up_to: 200, unit_price_minor: 350 },
      { up_to: 10_000, unit_price_minor: 250 },
    ],
    meter_rates: {
      sms_unit_minor: 2,
      whatsapp_unit_minor: 5,
      ai_thousand_tokens_minor: 10,
      compose_thousand_calls_minor: 20,
      object_storage_gb_minor: 15,
      backup_storage_gb_minor: 10,
    },
    annual_discount_bps: 1_000,
    multi_campus_discount_bps: 500,
  };
}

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
      <Controller
        name="currency_code"
        control={control}
        render={({ field }) => (
          <Input label="Currency (ISO-4217)" error={errors.currency_code?.message} {...field} />
        )}
      />
      <Controller
        name="tax_label"
        control={control}
        render={({ field }) => (
          <Input label="Tax label" error={errors.tax_label?.message} {...field} />
        )}
      />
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
  return (
    <Card padding="md" withBorder data-testid="control-plane-quote">
      <Stack gap="sm">
        <Title order={4}>Itemized commercial summary</Title>
        {!quote ? (
          <Text size="sm" c="dimmed">
            Run the calculator to view minor-unit line items across Base OS, Bricks, Capacity Bands,
            and Metered Envelopes.
          </Text>
        ) : (
          <Stack gap="sm">
            <Table>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Axis</Table.Th>
                  <Table.Th>Item</Table.Th>
                  <Table.Th>Amount</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {quote.items.map((item) => (
                  <Table.Tr key={`${item.axis}-${item.code}`}>
                    <Table.Td>{item.axis}</Table.Td>
                    <Table.Td>{item.code}</Table.Td>
                    <Table.Td>
                      {formatMinor(
                        item.amount_minor,
                        quote.minor_unit_exponent,
                        quote.currency_code,
                      )}
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
            <Group justify="space-between">
              <Text size="sm" c="dimmed">
                Discount applied
              </Text>
              <Badge tone="success">
                {formatMinor(quote.discount_minor, quote.minor_unit_exponent, quote.currency_code)}
              </Badge>
            </Group>
            <Group justify="space-between">
              <Text fw={600}>Total ({quote.billing_cycle})</Text>
              <Badge tone="accent">
                {formatMinor(quote.total_minor, quote.minor_unit_exponent, quote.currency_code)}
              </Badge>
            </Group>
          </Stack>
        )}
      </Stack>
    </Card>
  );
}

const DEFAULT_QUOTE_VALUES: ControlPlaneQuoteFormValues = {
  currency_code: "USD",
  edition: "multi_specialty_growth",
  campuses: 1,
  total_beds: 100,
  clinical_seats: 150,
  billing_cycle: "annual",
  sms_units: 2_000,
  whatsapp_units: 1_000,
  object_storage_gb: 200,
  tax_label: "standard_tax",
  tax_rate_bps: 1_800,
};

interface PricingPanelProps {
  defaultBricks: string[];
}

/** Calculates itemized 4-axis quotes with zero-billed statutory read-only archive bricks. */
export function PricingPanel({ defaultBricks }: PricingPanelProps) {
  const canQuote = useHasPermission(P.CONTROL_PLANE.PRICING_QUOTE);
  const quoteMutation = useCalculateQuoteMutation();
  const [quote, setQuote] = useState<PricingQuote | null>(null);
  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<ControlPlaneQuoteFormValues>({
    resolver: zodResolver(controlPlaneQuoteFormSchema),
    defaultValues: DEFAULT_QUOTE_VALUES,
  });

  const submitQuote = handleSubmit((values) => {
    const brickIds = defaultBricks.length > 0 ? defaultBricks : ["opd", "pharmacy", "lab"];
    const bricks: Record<string, BrickState> = Object.fromEntries(
      brickIds.map((b) => [b, "enabled" as const]),
    );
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
          tax_components: [{ label: values.tax_label, rate_bps: values.tax_rate_bps }],
        },
      },
      { onSuccess: (res) => setQuote(res) },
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
            <QuoteInputFields control={control} errors={errors} />
            {quoteMutation.isError && (
              <Alert tone="danger" title="Quote calculation failed">
                {quoteMutation.error instanceof Error
                  ? quoteMutation.error.message
                  : "Verify quote parameters and retry."}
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
      <QuoteSummaryCard quote={quote} />
    </SimpleGrid>
  );
}
