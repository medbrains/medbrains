import { Group, NumberInput, SimpleGrid, Stack, Text, TextInput } from "@mantine/core";
import { IconCalculator, IconMapPin } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { Badge, Card } from "@/components/ui";
import { computeSchemeEffectiveUnitCost, normalizeRackLocation } from "./marg-parity";

/**
 * Interactive Marg-parity `10+1` / `10+2` scheme dilution calculator and
 * Rack-Shelf-Bin address normalizer (`MB-261`).
 */
export function SchemeCostCalculator() {
  const [unitRate, setUnitRate] = useState<number | string>(110);
  const [billedQty, setBilledQty] = useState<number | string>(10);
  const [freeQty, setFreeQty] = useState<number | string>(1);
  const [tradeDiscountPct, setTradeDiscountPct] = useState<number | string>(0);
  const [rackInput, setRackInput] = useState("r01/s02/b04");

  const scheme = useMemo(
    () =>
      computeSchemeEffectiveUnitCost(
        Number(unitRate),
        Math.trunc(Number(billedQty)),
        Math.trunc(Number(freeQty)),
        Number(tradeDiscountPct),
      ),
    [unitRate, billedQty, freeQty, tradeDiscountPct],
  );

  const normalizedRack = useMemo(() => normalizeRackLocation(rackInput), [rackInput]);

  return (
    <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="sm">
      <Card padding="md">
        <Stack gap="xs">
          <Group justify="space-between" wrap="wrap">
            <Group gap="xs">
              <IconCalculator size={16} aria-hidden />
              <Text fw={600} size="sm">
                Purchase Scheme Cost Calculator (10+1 / 10+2)
              </Text>
            </Group>
            {scheme ? (
              <Badge tone="primary" size="sm">
                Effective: {scheme.effectiveUnitCost.toFixed(4)} / unit
              </Badge>
            ) : (
              <Badge tone="danger" size="sm">
                Check inputs
              </Badge>
            )}
          </Group>

          <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="xs">
            <NumberInput
              size="xs"
              label="PTR / Rate"
              value={unitRate}
              onChange={setUnitRate}
              min={0}
              decimalScale={2}
            />
            <NumberInput
              size="xs"
              label="Billed Qty"
              value={billedQty}
              onChange={setBilledQty}
              min={1}
              allowDecimal={false}
            />
            <NumberInput
              size="xs"
              label="Free Qty"
              value={freeQty}
              onChange={setFreeQty}
              min={0}
              allowDecimal={false}
            />
            <NumberInput
              size="xs"
              label="Trade Disc %"
              value={tradeDiscountPct}
              onChange={setTradeDiscountPct}
              min={0}
              max={100}
              decimalScale={2}
            />
          </SimpleGrid>

          {scheme && (
            <Group gap="md" wrap="wrap">
              <Text size="xs" c="dimmed">
                Total Units: <strong>{scheme.totalUnits}</strong>
              </Text>
              <Text size="xs" c="dimmed">
                Gross Billed: <strong>{scheme.grossBilled.toFixed(2)}</strong>
              </Text>
              <Text size="xs" c="dimmed">
                Net Billed: <strong>{scheme.netBilled.toFixed(2)}</strong>
              </Text>
            </Group>
          )}
        </Stack>
      </Card>

      <Card padding="md">
        <Stack gap="xs">
          <Group justify="space-between">
            <Group gap="xs">
              <IconMapPin size={16} aria-hidden />
              <Text fw={600} size="sm">
                Rack / Shelf / Bin Normalizer
              </Text>
            </Group>
            <Badge tone={normalizedRack ? "success" : "danger"} size="sm">
              {normalizedRack ?? "Invalid format"}
            </Badge>
          </Group>
          <TextInput
            size="xs"
            label="Shelf Location (RACK-SHELF-BIN or R/S/B)"
            value={rackInput}
            onChange={(e) => setRackInput(e.currentTarget.value)}
            placeholder="e.g., R01-S02-B04"
          />
          <Text size="xs" c="dimmed">
            Standardizes physical bin codes for FEFO picking and fast counter lookup.
          </Text>
        </Stack>
      </Card>
    </SimpleGrid>
  );
}
