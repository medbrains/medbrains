import { Group, Select, Stack, Text } from "@mantine/core";
import type { PharmacyOrderFormInput } from "@medbrains/schemas";
import type { PatientDischargeSummaryOption } from "@medbrains/types";
import { IconAlertTriangle, IconClipboardList } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button } from "@/components/ui";
import { pharmacyService } from "@/services/pharmacy.service";

/** Converts discharge summary medication rows into PharmacyOrderForm items and reports skipped lines. */
export function buildItemsFromDischargeSummary(summary: PatientDischargeSummaryOption) {
  const items: PharmacyOrderFormInput["items"] = [];
  let [buyOutsideCount, unnamedCount] = [0, 0];
  for (const med of summary.medications_on_discharge) {
    if (med.buy_outside) {
      buyOutsideCount += 1;
      continue;
    }
    const name = (med.drug_name ?? "").trim();
    if (!name) {
      unnamedCount += 1;
      continue;
    }
    const price = Number(med.unit_price ?? 0);
    items.push({
      catalog_item_id: med.catalog_item_id ?? "",
      drug_name: name,
      quantity: Math.max(1, med.quantity ?? 1),
      unit_price: Number.isFinite(price) ? price : 0,
      tax_percent: 0,
    });
  }
  return { items, buyOutsideCount, unnamedCount };
}

/** Optional discharge-summary picker for raising a take-home medicines order linked to IPD discharge. */
export function DischargeSummaryOrderSection({
  patientId,
  selectedSummaryId,
  onSelectSummary,
  onApplyItems,
}: {
  patientId: string;
  selectedSummaryId: string | null;
  onSelectSummary: (summary: PatientDischargeSummaryOption | null) => void;
  onApplyItems: (items: PharmacyOrderFormInput["items"]) => void;
}) {
  const q = useQuery({
    queryKey: ["pharmacy-patient-discharge-summaries", patientId],
    queryFn: () => pharmacyService.listDischargeSummaries(patientId),
    enabled: Boolean(patientId),
  });

  if (!patientId) return null;
  if (q.isLoading)
    return (
      <Text size="xs" c="dimmed">
        Checking patient discharge summaries...
      </Text>
    );
  if (q.isError) {
    return (
      <Alert tone="warning" icon={<IconAlertTriangle size={16} />}>
        Could not load discharge summaries for this patient.
      </Alert>
    );
  }
  const summaries = q.data;
  if (!summaries?.length) return null;

  const selected = summaries.find((s) => s.id === selectedSummaryId) ?? null;
  const parsed = selected ? buildItemsFromDischargeSummary(selected) : null;

  return (
    <Stack gap="xs">
      <Group align="flex-end" gap="xs">
        <Select
          style={{ flex: 1 }}
          label="Link to discharge summary"
          clearable
          data={summaries.map((s) => ({
            value: s.id,
            label: `Discharge summary (${s.status}) — ${new Date(s.created_at).toLocaleDateString()} (${s.medications_on_discharge.length} meds)`,
          }))}
          value={selectedSummaryId}
          onChange={(val) =>
            onSelectSummary(val ? (summaries.find((s) => s.id === val) ?? null) : null)
          }
        />
        {selected && parsed && parsed.items.length > 0 && (
          <Button
            size="sm"
            tone="secondary"
            leftSection={<IconClipboardList size={16} />}
            onClick={() => onApplyItems(parsed.items)}
          >
            Load {parsed.items.length} take-home meds
          </Button>
        )}
      </Group>
      {selected?.existing_order_id && (
        <Alert tone="info">
          This discharge summary already has a linked pharmacy order ({selected.existing_order_id}).
        </Alert>
      )}
      {parsed && parsed.unnamedCount > 0 && (
        <Alert tone="warning" icon={<IconAlertTriangle size={16} />}>
          {parsed.unnamedCount} medicine line(s) on the discharge summary have no drug name and were
          skipped.
        </Alert>
      )}
      {parsed && parsed.buyOutsideCount > 0 && (
        <Text size="xs" c="dimmed">
          {parsed.buyOutsideCount} line(s) marked buy-outside are excluded from pharmacy dispensing.
        </Text>
      )}
    </Stack>
  );
}
