import { Group, Stack, Text } from "@mantine/core";
import { IconAlertTriangle, IconRepeat } from "@tabler/icons-react";
import { useState } from "react";
import { loadFailedTitle, QueryError } from "@/components/QueryError";
import { Button, Card, Checkbox } from "@/components/ui";
import { dosesFreqCode, type RxItem } from "./rxModel";
import type { LastPrescription, LastRxState } from "./useLastPrescription";

interface RepeatLastRxProps {
  state: LastRxState;
  /** Puts the chosen lines on today's pad, through the same checks as a typed drug. */
  onRepeat: (items: RxItem[]) => void;
}

/** "Metformin 500 mg · BD · 30 days": the line as it will be copied. */
function lineText(it: RxItem): string {
  const course = it.ongoing ? "ongoing" : `${it.days} days`;
  return `${it.name} ${it.strength} · ${dosesFreqCode(it.doses, it.sos)} · ${course}`;
}

/**
 * The patient's last OPD prescription by any doctor, offered for repeat: all of it, or picked
 * line by line. Loading, a failed read (with retry) and "none" are each said plainly; a failed
 * read is never shown as "no previous prescription".
 */
export function RepeatLastRx({ state, onRepeat }: RepeatLastRxProps) {
  if (state.status === "error") {
    const title = loadFailedTitle("Last prescription", false);
    return <QueryError error={state.error} onRetry={state.retry} title={title} />;
  }
  if (state.status === "ready") return <LastRxCard last={state.last} onRepeat={onRepeat} />;
  return (
    <Text size="sm" c="dimmed">
      {state.status === "loading"
        ? "Looking up the last prescription…"
        : "No earlier OPD prescription for this patient."}
    </Text>
  );
}

type CardProps = Omit<RepeatLastRxProps, "state"> & { last: LastPrescription };

/**
 * One line of the last prescription: plain text, a checkbox under Pick, or, for a controlled
 * drug outside Pick, a held line saying why Repeat all leaves it off. Under Pick a controlled
 * line carries its marker in words, so the doctor ticks it knowingly.
 */
function LastRxLine(props: {
  it: RxItem;
  controlled?: string;
  picked: string[] | null;
  onToggle: (id: string) => void;
}) {
  const { it, controlled, picked, onToggle } = props;
  if (picked) {
    const marker = controlled ? `${controlled} · fresh prescription` : undefined;
    return (
      <Checkbox
        label={lineText(it)}
        description={marker}
        checked={picked.includes(it.id)}
        onChange={() => onToggle(it.id)}
      />
    );
  }
  if (!controlled) return <Text size="sm">{lineText(it)}</Text>;
  const name = `${it.name} ${it.strength}`.trim();
  return <HeldLine text={`${name}: not repeated. ${controlled}: prescribe it fresh.`} />;
}

/** A line left off the pad, with the reason in words (the icon is decoration only). */
function HeldLine({ text }: { text: string }) {
  return (
    <Group gap="xs" wrap="nowrap">
      <IconAlertTriangle size={16} aria-hidden />
      <Text size="sm">{text}</Text>
    </Group>
  );
}

/**
 * The last prescription's lines with Repeat all and Pick; held lines show why they stay off.
 * Repeat all skips controlled drugs (NDPS, Schedule X, H1); Pick may still add them.
 */
function LastRxCard({ last, onRepeat }: CardProps) {
  // The ids ticked under Pick; null while not picking.
  const [picked, setPicked] = useState<string[] | null>(null);
  /** Ticks or unticks one line under Pick. */
  const toggle = (id: string) =>
    setPicked((p) => (p?.includes(id) ? p.filter((x) => x !== id) : [...(p ?? []), id]));
  /** Sends the lines `keep` accepts to the pad and leaves Pick. */
  const repeat = (keep: (it: RxItem) => boolean) => {
    onRepeat(last.items.filter(keep));
    setPicked(null);
  };
  return (
    <Card withBorder padding="sm">
      <Stack gap="xs">
        <Group justify="space-between" gap="xs">
          <Text size="sm" fw={600}>
            Last Rx · {last.label}
          </Text>
          {last.items.length > 0 && !picked && (
            <Group gap="xs">
              <Button
                tone="secondary"
                size="xs"
                leftSection={<IconRepeat size={16} aria-hidden />}
                disabled={last.items.every((it) => last.controlled[it.id])}
                onClick={() => repeat((it) => !last.controlled[it.id])}
              >
                Repeat all
              </Button>
              <Button tone="ghost" size="xs" onClick={() => setPicked([])}>
                Pick
              </Button>
            </Group>
          )}
        </Group>
        {last.items.map((it) => (
          <LastRxLine
            key={it.id}
            it={it}
            controlled={last.controlled[it.id]}
            picked={picked}
            onToggle={toggle}
          />
        ))}
        {last.held.map((h) => (
          <HeldLine key={h.name} text={`${h.name}: not repeated. ${h.reason}`} />
        ))}
        {picked && (
          <Group gap="xs">
            <Button
              tone="primary"
              size="xs"
              disabled={picked.length === 0}
              onClick={() => repeat((it) => picked.includes(it.id))}
            >
              Add {picked.length} selected
            </Button>
            <Button tone="ghost" size="xs" onClick={() => setPicked(null)}>
              Cancel
            </Button>
          </Group>
        )}
      </Stack>
    </Card>
  );
}
