/**
 * Workspace 9: Daily Cash / UPI Collection Register & Day-Close Report.
 */
import {
  Alert,
  Badge,
  Box,
  Button,
  Card,
  Code,
  CopyButton,
  Group,
  Modal,
  NumberInput,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import { IconCheck, IconCopy, IconPlus, IconPrinter, IconQrcode } from "@tabler/icons-react";
import { QRCodeCanvas } from "qrcode.react";
import { useMemo, useState } from "react";
import { buildUpiUri } from "../data/clinicalHelpers";
import { COUNTRY_PACKS } from "../data/packs";
import { useClinicStore } from "../store/clinicStore";
import type { BillEntry } from "../store/clinicTypes";

/** Workspace 9: Daily Cash / UPI Collection Register & Day-Close Report. */
export function BillingScreen({
  onOpenSettings,
  onPrintBill,
  onPrintDayClose,
}: {
  onOpenSettings?: () => void;
  onPrintBill: (bill: BillEntry) => void;
  onPrintDayClose: () => void;
}) {
  const clinic = useClinicStore((s) => s.clinic);
  const bills = useClinicStore((s) => s.bills);
  const addBill = useClinicStore((s) => s.addBill);
  const markBillPaid = useClinicStore((s) => s.markBillPaid);
  const sym = COUNTRY_PACKS[clinic.country].symbol;

  const [addOpen, { toggle: toggleAdd, close: closeAdd }] = useDisclosure(false);
  const [qrBill, setQrBill] = useState<BillEntry | null>(null);
  const [patient, setPatient] = useState("");
  const [items, setItems] = useState("OPD Consult");
  const [amount, setAmount] = useState<number | string>(clinic.consultFee);
  const [mode, setMode] = useState<"UPI" | "Cash" | "Card" | "Pending">("UPI");

  const totals = useMemo(() => {
    let upi = 0;
    let cash = 0;
    let card = 0;
    let due = 0;
    for (const b of bills) {
      if (b.mode === "UPI") upi += b.amount;
      else if (b.mode === "Cash") cash += b.amount;
      else if (b.mode === "Card") card += b.amount;
      else due += b.amount;
    }
    return { collected: upi + cash + card, upi, cash, due };
  }, [bills]);

  return (
    <Stack gap="md">
      <Group justify="space-between" wrap="wrap">
        <Box>
          <Text size="xs" ff="monospace" fw={700} c="blue" tt="uppercase">
            Front Desk Accounts &amp; Day-Close
          </Text>
          <Title order={2}>Daily Cash / UPI Collection Register</Title>
        </Box>
        <Group>
          <Button leftSection={<IconPlus size={16} />} onClick={toggleAdd}>
            Record Payment
          </Button>
          <Button
            variant="default"
            leftSection={<IconPrinter size={16} />}
            onClick={onPrintDayClose}
          >
            Print Day-Close Report
          </Button>
        </Group>
      </Group>

      <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="sm">
        <Card withBorder padding="sm">
          <Text size="xs" ff="monospace" c="dimmed">
            COLLECTED TODAY
          </Text>
          <Title order={3}>
            {sym}
            {totals.collected}
          </Title>
        </Card>
        <Card withBorder padding="sm">
          <Text size="xs" ff="monospace" c="dimmed">
            UPI RECEIVED
          </Text>
          <Title order={3}>
            {sym}
            {totals.upi}
          </Title>
        </Card>
        <Card withBorder padding="sm">
          <Text size="xs" ff="monospace" c="dimmed">
            CASH DRAWER
          </Text>
          <Title order={3}>
            {sym}
            {totals.cash}
          </Title>
        </Card>
        <Card withBorder padding="sm">
          <Text size="xs" ff="monospace" c="dimmed">
            PENDING DUES
          </Text>
          <Title order={3} c="red">
            {sym}
            {totals.due}
          </Title>
        </Card>
      </SimpleGrid>

      <Modal
        opened={addOpen}
        onClose={closeAdd}
        centered
        size="md"
        title={<Text fw={700}>Record Payment / Invoice</Text>}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!patient.trim()) return;
            addBill({
              patient: patient.trim(),
              items: items.trim(),
              amount: Number(amount) || 0,
              mode,
            });
            setPatient("");
            closeAdd();
          }}
        >
          <Stack gap="sm">
            <TextInput
              label="Patient"
              placeholder="Arjun K."
              value={patient}
              onChange={(e) => setPatient(e.currentTarget.value)}
              required
            />
            <TextInput
              label="Items"
              value={items}
              onChange={(e) => setItems(e.currentTarget.value)}
              required
            />
            <SimpleGrid cols={2} spacing="sm">
              <NumberInput
                label={`Amount (${sym.trim()})`}
                value={amount}
                onChange={setAmount}
                min={0}
              />
              <Select
                label="Mode"
                value={mode}
                onChange={(v) => setMode((v as "UPI" | "Cash" | "Card" | "Pending") ?? "UPI")}
                data={["UPI", "Cash", "Card", "Pending"]}
              />
            </SimpleGrid>
            <Group justify="flex-end" mt="xs">
              <Button variant="default" onClick={closeAdd}>
                Cancel
              </Button>
              <Button type="submit">Save Entry</Button>
            </Group>
          </Stack>
        </form>
      </Modal>

      <Card withBorder padding="sm">
        <Table.ScrollContainer minWidth={680}>
          <Table striped highlightOnHover verticalSpacing="sm">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Invoice / Patient</Table.Th>
                <Table.Th>Breakdown</Table.Th>
                <Table.Th>Mode</Table.Th>
                <Table.Th>Amount</Table.Th>
                <Table.Th>Actions</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {bills.length === 0 ? (
                <Table.Tr>
                  <Table.Td colSpan={5}>
                    <Text size="sm" c="dimmed" ta="center" py="lg">
                      No bills recorded today yet. Sign a Case Sheet or click Record Payment to
                      generate an invoice &amp; UPI QR.
                    </Text>
                  </Table.Td>
                </Table.Tr>
              ) : (
                bills.map((b) => (
                  <Table.Tr key={b.id}>
                    <Table.Td>
                      <Text fw={700} size="sm">
                        {b.id} · {b.patient}
                      </Text>
                      <Text size="xs" c="dimmed">
                        {b.date}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">{b.items}</Text>
                    </Table.Td>
                    <Table.Td>
                      <Badge color={b.mode === "Pending" ? "red" : "green"} variant="light">
                        {b.mode}
                      </Badge>
                    </Table.Td>
                    <Table.Td>
                      <Text fw={700} ff="monospace">
                        {sym}
                        {b.amount}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Group gap="xs" wrap="nowrap">
                        {b.mode === "Pending" && (
                          <>
                            <Button
                              size="xs"
                              variant="light"
                              color="grape"
                              leftSection={<IconQrcode size={14} />}
                              onClick={() => setQrBill(b)}
                            >
                              UPI QR
                            </Button>
                            <Button
                              size="xs"
                              leftSection={<IconCheck size={14} />}
                              onClick={() => markBillPaid(b.id, "UPI")}
                            >
                              Paid
                            </Button>
                          </>
                        )}
                        <Button
                          size="xs"
                          variant="light"
                          leftSection={<IconPrinter size={14} />}
                          onClick={() => onPrintBill(b)}
                        >
                          Receipt
                        </Button>
                      </Group>
                    </Table.Td>
                  </Table.Tr>
                ))
              )}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      </Card>

      <Modal
        opened={qrBill !== null}
        onClose={() => setQrBill(null)}
        centered
        title={
          <Group gap="xs">
            <IconQrcode size={18} />
            <Text fw={700}>Scan &amp; Pay UPI QR — {qrBill?.id}</Text>
          </Group>
        }
      >
        {qrBill &&
          (() => {
            const trimmedUpi = clinic.upiId?.trim() ?? "";
            const realUpi = trimmedUpi && trimmedUpi !== "citycare@upi" ? trimmedUpi : "";
            if (!realUpi) {
              return (
                <Stack gap="md">
                  <Alert color="orange" variant="light" title="Set your clinic UPI ID first">
                    Add your real clinic UPI ID in{" "}
                    <strong>10. Hospital Settings &amp; AYUSH</strong> before showing a payment QR
                    code to patients.
                  </Alert>
                  <Group justify="flex-end">
                    <Button variant="default" onClick={() => setQrBill(null)}>
                      Close
                    </Button>
                    {onOpenSettings && (
                      <Button
                        onClick={() => {
                          setQrBill(null);
                          onOpenSettings();
                        }}
                      >
                        Open Hospital Settings →
                      </Button>
                    )}
                  </Group>
                </Stack>
              );
            }
            const upiUri = buildUpiUri(
              realUpi,
              clinic.name,
              qrBill.amount,
              `${qrBill.id} ${qrBill.items}`,
            );
            return (
              <Stack align="center" gap="md">
                <Text fw={700} size="lg">
                  {qrBill.patient} · {sym}
                  {qrBill.amount}
                </Text>
                <Card withBorder padding="md">
                  <QRCodeCanvas value={upiUri} size={210} />
                </Card>
                <Text size="xs" c="dimmed" ta="center">
                  UPI ID: <strong>{realUpi}</strong> · Works with GPay, PhonePe, Paytm &amp; BHIM
                </Text>
                <Code block w="100%">
                  {upiUri}
                </Code>
                <Group w="100%" justify="space-between">
                  <CopyButton value={upiUri}>
                    {({ copied, copy }) => (
                      <Button
                        size="xs"
                        variant="default"
                        leftSection={copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                        onClick={copy}
                      >
                        {copied ? "UPI Link Copied" : "Copy UPI Link"}
                      </Button>
                    )}
                  </CopyButton>
                  <Button
                    size="sm"
                    color="green"
                    leftSection={<IconCheck size={16} />}
                    onClick={() => {
                      markBillPaid(qrBill.id, "UPI");
                      notifications.show({
                        title: "Payment recorded",
                        message: `${qrBill.id} marked paid via UPI (${sym}${qrBill.amount}).`,
                        color: "green",
                      });
                      setQrBill(null);
                    }}
                  >
                    Payment Received — Mark Paid
                  </Button>
                </Group>
              </Stack>
            );
          })()}
      </Modal>
    </Stack>
  );
}
