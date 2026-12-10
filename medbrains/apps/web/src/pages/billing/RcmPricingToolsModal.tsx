import {
  Group,
  NumberInput,
  Select,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { billingApi } from "@medbrains/api/modules/billing";
import { IconCalculator, IconFileImport } from "@tabler/icons-react";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, Badge, Button, Card, Modal } from "@/components/ui";

const DEFAULT_ROOM_RULES = [
  { room_category: "general", default_multiplier: "1.0" },
  { room_category: "semi_private", default_multiplier: "1.25" },
  { room_category: "private", default_multiplier: "1.5" },
  { room_category: "deluxe", default_multiplier: "1.75" },
  { room_category: "suite", default_multiplier: "2.0" },
];

const CHARGE_GROUPS = [
  { value: "surgeon", label: "Surgeon / OT" },
  { value: "lab", label: "Laboratory" },
  { value: "pharmacy", label: "Pharmacy (MRP exempt)" },
  { value: "consumables", label: "Consumables (MRP exempt)" },
];

const ROOM_OPTIONS = [
  { value: "general", label: "General (1.0x)" },
  { value: "semi_private", label: "Semi-Private (1.25x)" },
  { value: "private", label: "Private (1.5x)" },
  { value: "deluxe", label: "Deluxe (1.75x)" },
  { value: "suite", label: "Suite (2.0x)" },
];

const SCHEME_OPTIONS = [
  { value: "pmjay", label: "PM-JAY HBP 2.2" },
  { value: "cghs", label: "CGHS" },
  { value: "echs", label: "ECHS" },
  { value: "state_scheme", label: "State Health Scheme" },
];

const SAMPLE_SCHEME_CSV = [
  "code,specialty,procedure_name,non_nabh_rate,nabh_rate,stratification_pct",
  "SG001,General Surgery,Laparoscopic Cholecystectomy,18000,20700,10",
  "OB012,OBG,LSCS Delivery Package,11500,13225,0",
].join("\n");

/** Room-category differential tariff simulator card (MB-276). */
function RoomTierQuoteCard() {
  const [baseRate, setBaseRate] = useState(1000);
  const [chargeGroup, setChargeGroup] = useState("surgeon");
  const [roomCategory, setRoomCategory] = useState("deluxe");
  const quoteMutation = useMutation({
    mutationFn: () =>
      billingApi.quoteRoomTierPrice({
        base_rate: String(baseRate),
        charge_group: chargeGroup,
        active_room_category: roomCategory,
        rules: DEFAULT_ROOM_RULES,
      }),
  });

  return (
    <Card>
      <Stack gap="sm">
        <Group justify="space-between">
          <Text fw={600} size="sm">
            Room-category differential tariff quote
          </Text>
          <Badge tone="info">MRP locked at 1.0x</Badge>
        </Group>
        <Group grow align="end">
          <NumberInput
            label="Base rate"
            min={0}
            value={baseRate}
            onChange={(v) => setBaseRate(Number(v) || 0)}
          />
          <Select
            label="Charge group"
            value={chargeGroup}
            onChange={(v) => setChargeGroup(v ?? "surgeon")}
            data={CHARGE_GROUPS}
          />
          <Select
            label="Room category"
            value={roomCategory}
            onChange={(v) => setRoomCategory(v ?? "general")}
            data={ROOM_OPTIONS}
          />
        </Group>
        <Group justify="flex-end">
          <Button
            tone="primary"
            size="xs"
            leftSection={<IconCalculator size={16} />}
            loading={quoteMutation.isPending}
            onClick={() => quoteMutation.mutate()}
          >
            Calculate rate
          </Button>
        </Group>
        {quoteMutation.data && (
          <Alert tone="info" title={`Effective rate: ${quoteMutation.data.effective_rate}`}>
            Multiplier {quoteMutation.data.applied_multiplier}x (
            {quoteMutation.data.applied_room_category})
            {quoteMutation.data.exempt_reason
              ? ` • Exempt: ${quoteMutation.data.exempt_reason}`
              : ""}
          </Alert>
        )}
      </Stack>
    </Card>
  );
}

/** Result banners for scheme CSV parse & multi-procedure calculations. */
function SchemeResults({
  csvData,
  multiData,
}: {
  csvData?: {
    parsed_count: number;
    entries: Array<{ code: string; procedure_name: string; effective_rate: string }>;
  };
  multiData?: { procedure_count: number; total_payable: string };
}) {
  return (
    <>
      {csvData && (
        <Alert tone="success" title={`Parsed ${csvData.parsed_count} scheme entries`}>
          {csvData.entries
            .slice(0, 4)
            .map((e) => `${e.code}: ${e.procedure_name} (${e.effective_rate})`)
            .join(" • ")}
        </Alert>
      )}
      {multiData && (
        <Alert
          tone="info"
          title={`Cascading payable (${multiData.procedure_count}): ${multiData.total_payable}`}
        >
          100% primary, 50% secondary, 25% tertiary descending by tariff.
        </Alert>
      )}
    </>
  );
}

/** PM-JAY / CGHS / ECHS / State scheme tariff CSV importer & multi-procedure calculator (MB-281). */
function SchemeTariffCard() {
  const [scheme, setScheme] = useState<"pmjay" | "cghs" | "echs" | "state_scheme">("pmjay");
  const [isNabh, setIsNabh] = useState(true);
  const [csvText, setCsvText] = useState(SAMPLE_SCHEME_CSV);
  const [multiRates, setMultiRates] = useState("20000, 10000, 8000");

  const csvMutation = useMutation({
    mutationFn: () =>
      billingApi.parseSchemeTariffCsv({ scheme, is_nabh_accredited: isNabh, csv_input: csvText }),
  });
  const multiMutation = useMutation({
    mutationFn: () =>
      billingApi.computeMultiProcedurePayable({
        procedure_rates: multiRates
          .split(",")
          .map((v) => v.trim())
          .filter((v) => v.length > 0 && !Number.isNaN(Number(v))),
      }),
  });

  return (
    <Card>
      <Stack gap="sm">
        <Text fw={600} size="sm">
          PM-JAY / CGHS / ECHS / State scheme tariff loader
        </Text>
        <Group grow align="center">
          <Select
            label="Scheme"
            value={scheme}
            onChange={(v) => {
              if (v === "pmjay" || v === "cghs" || v === "echs" || v === "state_scheme")
                setScheme(v);
            }}
            data={SCHEME_OPTIONS}
          />
          <Switch
            label="NABH accredited rate"
            checked={isNabh}
            onChange={(e) => setIsNabh(e.currentTarget.checked)}
            mt="md"
          />
        </Group>
        <Textarea
          label="Scheme tariff CSV"
          minRows={3}
          value={csvText}
          onChange={(e) => setCsvText(e.currentTarget.value)}
        />
        <Group justify="space-between" align="end">
          <TextInput
            label="Multi-procedure rates"
            value={multiRates}
            onChange={(e) => setMultiRates(e.currentTarget.value)}
            style={{ flex: 1 }}
          />
          <Button
            tone="secondary"
            size="xs"
            loading={multiMutation.isPending}
            onClick={() => multiMutation.mutate()}
          >
            Calc 100/50/25%
          </Button>
          <Button
            tone="primary"
            size="xs"
            leftSection={<IconFileImport size={16} />}
            loading={csvMutation.isPending}
            onClick={() => csvMutation.mutate()}
          >
            Parse CSV
          </Button>
        </Group>
        <SchemeResults csvData={csvMutation.data} multiData={multiMutation.data} />
      </Stack>
    </Card>
  );
}

/** Button + modal launcher for room-tier tariff and government scheme tools. */
export function RcmPricingToolsButton() {
  const [opened, { open, close }] = useDisclosure(false);
  return (
    <>
      <Button tone="secondary" size="xs" leftSection={<IconCalculator size={16} />} onClick={open}>
        Room-tier &amp; Scheme Tools
      </Button>
      <Modal
        opened={opened}
        onClose={close}
        title="Room-tier tariff & government scheme tools"
        size="lg"
      >
        <Stack gap="md">
          <RoomTierQuoteCard />
          <SchemeTariffCard />
        </Stack>
      </Modal>
    </>
  );
}
