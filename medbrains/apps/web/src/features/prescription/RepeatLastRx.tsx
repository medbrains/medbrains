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

/** The last prescription's lines with Repeat all and Pick; held lines show why they stay off. */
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
                onClick={() => repeat(() => true)}
              >
                Repeat all
              </Button>
              <Button tone="ghost" size="xs" onClick={() => setPicked([])}>
                Pick
              </Button>
            </Group>
          )}
        </Group>
        {last.items.map((it) =>
          picked ? (
            <Checkbox
              key={it.id}
              label={lineText(it)}
              checked={picked.includes(it.id)}
              onChange={() => toggle(it.id)}
            />
          ) : (
            <Text key={it.id} size="sm">
              {lineText(it)}
            </Text>
          ),
        )}
        {last.held.map((h) => (
          <Group key={h.name} gap="xs" wrap="nowrap">
            <IconAlertTriangle size={16} aria-hidden />
            <Text size="sm">{`${h.name}: not repeated. ${h.reason}`}</Text>
          </Group>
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
