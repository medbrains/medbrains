import { Group, Stack, Text, TextInput } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconBarcode } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { Alert, Badge, Button, Modal } from "@/components/ui";

interface ParsedUdi {
  gtin: string;
  expiryIso: string | null;
  lot: string | null;
  serial: string | null;
  expired: boolean;
}

/** Converts a GS1 `YYMMDD` token to an ISO date string. */
function formatGs1Expiry(val: string): string | null {
  if (!/^\d{6}$/.test(val)) return null;
  const dd = val.slice(4, 6) === "00" ? "28" : val.slice(4, 6);
  return `20${val.slice(0, 2)}-${val.slice(2, 4)}-${dd}`;
}

/** Parses a GS1-128 UDI implant barcode string (`(01)...(17)...(10)...(21)...`). */
export function parseGs1Udi(raw: string, todayIso: string): ParsedUdi | null {
  const map = new Map<string, string>();
  for (const seg of raw.trim().split("(")) {
    const idx = seg.indexOf(")");
    if (idx > 0) map.set(seg.slice(0, idx), seg.slice(idx + 1).trim());
  }
  const gtin = map.get("01") ?? "";
  if (gtin.length !== 14) return null;
  const expiryIso = formatGs1Expiry(map.get("17") ?? "");
  return {
    gtin,
    expiryIso,
    lot: map.get("10") || null,
    serial: map.get("21") || null,
    expired: expiryIso !== null && expiryIso < todayIso,
  };
}

/** Modal body for OT GS1/UDI implant barcode verification (MB-283). */
function ImplantUdiBody() {
  const [barcode, setBarcode] = useState("(01)08901234567890(17)280630(10)STENT99(21)SN12345");
  const todayIso = new Date().toISOString().slice(0, 10);
  const parsed = useMemo(() => parseGs1Udi(barcode, todayIso), [barcode, todayIso]);

  return (
    <Stack gap="sm">
      <TextInput
        label="Scan or paste GS1-128 / UDI barcode"
        value={barcode}
        onChange={(e) => setBarcode(e.currentTarget.value)}
      />
      {parsed ? (
        <Alert
          tone={parsed.expired ? "danger" : "success"}
          title={parsed.expired ? "EXPIRED IMPLANT — DO NOT USE" : "Valid UDI implant verified"}
        >
          <Stack gap={4}>
            <Group gap="xs">
              <Badge tone="info">GTIN: {parsed.gtin}</Badge>
              {parsed.lot && <Badge tone="neutral">Lot: {parsed.lot}</Badge>}
              {parsed.serial && <Badge tone="neutral">Serial: {parsed.serial}</Badge>}
            </Group>
            <Text size="xs">Expiry: {parsed.expiryIso ?? "Not encoded"}</Text>
          </Stack>
        </Alert>
      ) : (
        <Alert tone="warning" title="Waiting for valid (01) 14-digit GTIN">
          Scan a GS1-128 UDI label containing at least (01) GTIN and (17) Expiry.
        </Alert>
      )}
    </Stack>
  );
}

/** Button + modal launcher for OT Implant GS1/UDI Barcode Scanner (MB-283). */
export function ImplantUdiScannerButton() {
  const [opened, { open, close }] = useDisclosure(false);
  return (
    <>
      <Button tone="secondary" size="xs" leftSection={<IconBarcode size={16} />} onClick={open}>
        Scan Implant UDI
      </Button>
      <Modal
        opened={opened}
        onClose={close}
        title="OT Implant GS1 / UDI Barcode Verification"
        size="md"
      >
        <ImplantUdiBody />
      </Modal>
    </>
  );
}
