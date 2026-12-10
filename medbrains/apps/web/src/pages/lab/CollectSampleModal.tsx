import { Box, Group, Stack, Text } from "@mantine/core";
import type { LabOrder, LabTestDefaults } from "@medbrains/types";
import {
  IconAlertTriangle,
  IconBarcode,
  IconCheck,
  IconShieldCheck,
  IconTestPipe,
} from "@tabler/icons-react";
import type { ComponentProps } from "react";
import { useRef } from "react";
import { PatientNameCell } from "@/components/PatientNameCell";
import { Badge, Button, Input, Modal } from "@/components/ui";
import { statusColor } from "@/lib/status-colors";
import styles from "./lab-workbench.module.scss";
import { toBadgeTone } from "./shared";

interface CollectSampleModalProps {
  opened: boolean;
  onClose: () => void;
  order: LabOrder;
  patient?: ComponentProps<typeof PatientNameCell>["identity"];
  ageYears?: number | null;
  test?: LabTestDefaults | null;
  testName?: string;
  testCode?: string;
  scannedId: string;
  onScannedIdChange: (value: string) => void;
  tubeBarcode: string;
  onTubeBarcodeChange: (value: string) => void;
  pending: boolean;
  onConfirm: (trimmedId: string) => void;
}

/** Evaluates live wristband match without ever revealing the patient's UHID. */
function matchState(
  scannedId: string,
  expectedUhid?: string | null,
): "empty" | "match" | "mismatch" | "typing" {
  const provided = scannedId.trim();
  if (!provided) return "empty";
  const expected = expectedUhid?.trim();
  if (!expected) return "typing";
  if (provided.toLowerCase() === expected.toLowerCase()) return "match";
  if (provided.length >= expected.length) return "mismatch";
  return "typing";
}

/** Displays patient and specimen context side-by-side before the draw. */
function CollectOrderSummary({
  order,
  patient,
  ageYears,
  test,
  testName,
  testCode,
}: Pick<
  CollectSampleModalProps,
  "order" | "patient" | "ageYears" | "test" | "testName" | "testCode"
>) {
  const displayTest = testName ?? test?.name ?? "Lab order";
  const displayCode = testCode ?? test?.code;
  return (
    <Box className={styles.collectSummaryGrid}>
      <Stack gap={4} className={styles.collectSummaryCell}>
        <Text size="xs" fw={700} c="dimmed" tt="uppercase" ff="monospace">
          Collecting from
        </Text>
        <Group gap="xs" align="center" wrap="wrap">
          <PatientNameCell
            patientId={order.patient_id}
            identity={patient}
            showUhid={false}
            showGender
          />
          {ageYears != null && (
            <Text size="xs" c="dimmed" ff="monospace">
              {`${ageYears} y`}
            </Text>
          )}
        </Group>
        <Text size="xs" c="dimmed">
          UHID hidden — verify from wristband
        </Text>
      </Stack>

      <Stack gap={4} className={styles.collectSummaryCell}>
        <Group justify="space-between" gap="xs" wrap="nowrap">
          <Text size="xs" fw={700} c="dimmed" tt="uppercase" ff="monospace">
            Test &amp; specimen
          </Text>
          <Badge tone={toBadgeTone(statusColor(order.priority))} size="xs">
            {order.priority.toUpperCase()}
          </Badge>
        </Group>
        <Text size="sm" fw={600} lineClamp={1}>
          {displayTest}
        </Text>
        <Group gap="xs" wrap="wrap">
          {displayCode && (
            <Text size="xs" c="dimmed" ff="monospace">
              {displayCode}
            </Text>
          )}
          {test?.sample_type && (
            <Badge tone="neutral" size="xs">
              {test.sample_type}
            </Badge>
          )}
          <Text size="xs" c="dimmed" ff="monospace">
            {`#${order.id.slice(0, 8)}`}
          </Text>
        </Group>
      </Stack>
    </Box>
  );
}

/** Compact feedback pill for wristband scan status. */
function IdentityMatchBadge({ state }: { state: ReturnType<typeof matchState> }) {
  if (state === "match") {
    return (
      <Badge tone="success" size="xs" leftSection={<IconShieldCheck size={12} />}>
        Wristband matches order
      </Badge>
    );
  }
  if (state === "mismatch") {
    return (
      <Badge tone="danger" size="xs" leftSection={<IconAlertTriangle size={12} />}>
        ID mismatch — stop &amp; re-check
      </Badge>
    );
  }
  return (
    <Badge tone="neutral" size="xs">
      Required
    </Badge>
  );
}

/**
 * Stitch Enterprise Carbon IPSG.1 Specimen Collection modal.
 * Enforces positive patient identification (wristband/UHID match without
 * leaking the UHID on screen) and supports barcode-scanner Enter auto-advance
 * from wristband scan straight to tube barcode and confirmation.
 */
export function CollectSampleModal(props: CollectSampleModalProps) {
  const { opened, onClose, order, patient, ageYears, test, testName, testCode } = props;
  const { scannedId, onScannedIdChange, tubeBarcode, onTubeBarcodeChange, pending, onConfirm } =
    props;
  const tubeInputRef = useRef<HTMLInputElement>(null);
  const state = matchState(scannedId, patient?.uhid);
  const canSubmit = scannedId.trim().length > 0;

  return (
    <Modal opened={opened} onClose={onClose} title="Collect specimen" size="md">
      <Stack gap="md">
        <Box className={styles.collectSafetyBar}>
          <IconAlertTriangle size={16} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
          <Text size="xs">
            <strong>IPSG.1 Positive Patient Identification:</strong> scan the patient&apos;s
            wristband or type their UHID before drawing to prevent wrong-blood-in-tube.
          </Text>
        </Box>

        <CollectOrderSummary
          order={order}
          patient={patient}
          ageYears={ageYears}
          test={test}
          testName={testName}
          testCode={testCode}
        />

        <Box className={styles.collectStepCard}>
          <Stack gap="xs">
            <Group justify="space-between" align="center" gap="xs">
              <Group gap="xs">
                <Box className={styles.stepNum} data-state={state === "match" ? "done" : "active"}>
                  {state === "match" ? <IconCheck size={12} stroke={2.5} aria-hidden /> : "1"}
                </Box>
                <Text size="xs" fw={600}>
                  Scan wristband / enter UHID
                </Text>
              </Group>
              <IdentityMatchBadge state={state} />
            </Group>
            <Input
              aria-label="Scan wristband / enter UHID"
              placeholder="Scan patient wristband or enter UHID"
              leftSection={<IconBarcode size={16} aria-hidden />}
              className={styles.collectInput}
              value={scannedId}
              onChange={(e) => onScannedIdChange(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && canSubmit) {
                  e.preventDefault();
                  tubeInputRef.current?.focus();
                }
              }}
              autoFocus
            />
          </Stack>
        </Box>

        <Box className={styles.collectStepCard}>
          <Stack gap="xs">
            <Group justify="space-between" align="center" gap="xs">
              <Group gap="xs">
                <Box className={styles.stepNum} data-state={tubeBarcode.trim() ? "done" : "idle"}>
                  {tubeBarcode.trim() ? <IconCheck size={12} stroke={2.5} aria-hidden /> : "2"}
                </Box>
                <Text size="xs" fw={600}>
                  Specimen tube barcode
                </Text>
              </Group>
              <Badge tone="neutral" size="xs">
                Optional · Analyzer link
              </Badge>
            </Group>
            <Input
              ref={tubeInputRef}
              aria-label="Specimen tube barcode"
              placeholder="Scan tube label barcode (links HL7 / ASTM results)"
              leftSection={<IconTestPipe size={16} aria-hidden />}
              className={styles.collectInput}
              value={tubeBarcode}
              onChange={(e) => onTubeBarcodeChange(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && canSubmit && !pending) {
                  e.preventDefault();
                  onConfirm(scannedId.trim());
                }
              }}
            />
          </Stack>
        </Box>

        <Group justify="space-between" align="center" wrap="wrap" className={styles.collectFooter}>
          <Text size="xs" c="dimmed">
            {state === "match"
              ? "Identity verified — ready to collect."
              : "Press Enter after scanning to jump to tube barcode."}
          </Text>
          <Group gap="xs">
            <Button tone="secondary" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button
              tone="primary"
              size="sm"
              leftSection={<IconCheck size={15} />}
              loading={pending}
              disabled={!canSubmit}
              onClick={() => onConfirm(scannedId.trim())}
            >
              Confirm &amp; collect
            </Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}
