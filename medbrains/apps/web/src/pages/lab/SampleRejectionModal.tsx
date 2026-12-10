import { Group, Stack, Text } from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import { useState } from "react";
import { Alert, Button, Modal, Select, TextArea } from "@/components/ui";

/** Standardized NABL ISO 15189 pre-analytical specimen rejection codes (`MB-264`). */
export const PRE_ANALYTICAL_REJECTION_CODES = [
  {
    code: "HEM",
    label: "Hemolyzed",
    description: "Visible serum/plasma hemolysis affecting analyte accuracy.",
  },
  {
    code: "LIP",
    label: "Lipemic",
    description: "Gross lipemia interfering with photometric/turbidimetric assay.",
  },
  {
    code: "CLT",
    label: "Clotted",
    description: "Micro- or macro-clot present in anticoagulated specimen.",
  },
  { code: "QNS", label: "QNS", description: "Quantity not sufficient for ordered panel." },
  {
    code: "UNL",
    label: "Unlabeled",
    description: "Container missing patient identifiers or barcode.",
  },
  {
    code: "WTB",
    label: "Wrong Tube",
    description: "Incorrect anticoagulant or collection container used.",
  },
  {
    code: "DLT",
    label: "Delayed Transport",
    description: "Transit exceeded stability window for ordered analyte.",
  },
] as const;

export type PreAnalyticalRejectionCode = (typeof PRE_ANALYTICAL_REJECTION_CODES)[number]["code"];

const REJECTION_OPTIONS = PRE_ANALYTICAL_REJECTION_CODES.map((item) => ({
  value: item.code,
  label: `${item.code} — ${item.label}`,
}));

/** Formats a standardized NABL pre-analytical rejection code and optional note for audit persistence. */
export function formatRejectionReason(
  code: PreAnalyticalRejectionCode | string,
  details: string,
): string {
  const entry = PRE_ANALYTICAL_REJECTION_CODES.find((item) => item.code === code);
  const prefix = entry ? `[${entry.code}] ${entry.label}` : `[${code}]`;
  const note = details.trim();
  return note ? `${prefix}: ${note}` : prefix;
}

export interface SampleRejectionModalProps {
  opened: boolean;
  initialReason?: string;
  pending: boolean;
  onClose: () => void;
  onConfirm: (formattedReason: string) => void;
}

/** Modal capturing a standardized NABL pre-analytical rejection code and clinical reason. */
export function SampleRejectionModal({
  opened,
  initialReason = "",
  pending,
  onClose,
  onConfirm,
}: SampleRejectionModalProps) {
  const [code, setCode] = useState<string | null>("HEM");
  const [notes, setNotes] = useState(initialReason);

  const selected = PRE_ANALYTICAL_REJECTION_CODES.find((item) => item.code === code);

  /** Resets transient modal inputs and closes the dialog. */
  function handleClose(): void {
    setCode("HEM");
    setNotes("");
    onClose();
  }

  /** Submits the formatted NABL rejection payload and resets modal inputs. */
  function handleSubmit(): void {
    if (!code) return;
    onConfirm(formatRejectionReason(code, notes));
    setCode("HEM");
    setNotes("");
  }

  return (
    <Modal
      opened={opened}
      onClose={handleClose}
      title="Reject specimen (NABL pre-analytical)"
      size="md"
    >
      <Stack gap="sm">
        <Alert
          tone="warning"
          icon={<IconAlertTriangle size={16} />}
          title="Re-draw required on rejection"
        >
          Select the standardized pre-analytical rejection code so ward staff and NABL quality
          audits record the exact failure cause.
        </Alert>

        <Select
          label="Rejection code"
          required
          data={REJECTION_OPTIONS}
          value={code}
          onChange={setCode}
          placeholder="Select NABL rejection code"
        />

        {selected && (
          <Text size="xs" c="dimmed">
            {selected.description}
          </Text>
        )}

        <TextArea
          label="Additional notes (optional)"
          placeholder="e.g., EDTA tube 40% clotted on arrival; ward nurse notified for redraw."
          minRows={2}
          value={notes}
          onChange={(event) => setNotes(event.currentTarget.value)}
        />

        <Group justify="flex-end" gap="xs">
          <Button tone="secondary" size="xs" onClick={handleClose}>
            Cancel
          </Button>
          <Button tone="danger" size="xs" disabled={!code} loading={pending} onClick={handleSubmit}>
            Confirm rejection
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
