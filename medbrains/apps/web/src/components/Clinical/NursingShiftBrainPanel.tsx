import { Box, Group, ScrollArea, Stack, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import {
  IconActivity,
  IconAlertTriangle,
  IconCalculator,
  IconCheck,
  IconClock,
  IconDroplet,
  IconPill,
} from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { Badge, type BadgeTone, Button, Card } from "@/components/ui";
import { IvInfusionCalculatorModal } from "./IvInfusionCalculatorModal";

export type ShiftWindow = "morning" | "evening" | "night";

export interface ShiftBrainTask {
  id: string;
  hour: number;
  kind: "mar" | "vitals" | "io" | "nursing";
  label: string;
  detail?: string;
  status: "overdue" | "due" | "done" | "scheduled";
  isHighAlert?: boolean;
}

const SHIFT_HOURS: Record<
  ShiftWindow,
  readonly [number, number, number, number, number, number, number, number]
> = {
  morning: [7, 8, 9, 10, 11, 12, 13, 14],
  evening: [15, 16, 17, 18, 19, 20, 21, 22],
  night: [23, 0, 1, 2, 3, 4, 5, 6],
};

const STATUS_TONE: Record<ShiftBrainTask["status"], BadgeTone> = {
  overdue: "danger",
  due: "warning",
  done: "success",
  scheduled: "neutral",
};

/** Formats a 24-hour slot integer as `HH:00`. */
function formatHour(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00`;
}

/** Builds default q4h vitals and I&O check slots for the active nursing shift. */
export function buildDefaultRoutineTasks(shift: ShiftWindow): ShiftBrainTask[] {
  const hours = SHIFT_HOURS[shift];
  return [
    {
      id: `vitals-${hours[1]}`,
      hour: hours[1],
      kind: "vitals",
      label: "Routine Vitals",
      detail: "BP, SpO2, Temp, HR",
      status: "due",
    },
    {
      id: `io-${hours[3]}`,
      hour: hours[3],
      kind: "io",
      label: "I&O Fluid Balance",
      detail: "Intake & urine output",
      status: "scheduled",
    },
    {
      id: `vitals-${hours[5]}`,
      hour: hours[5],
      kind: "vitals",
      label: "Routine Vitals",
      detail: "BP, SpO2, Temp, HR",
      status: "scheduled",
    },
    {
      id: `handoff-${hours[7]}`,
      hour: hours[7],
      kind: "nursing",
      label: "Shift Handoff Check",
      detail: "ISBAR + line check",
      status: "scheduled",
    },
  ];
}

/** Returns the semantic Tabler icon for a shift timeline item kind. */
function KindIcon({ kind }: { kind: ShiftBrainTask["kind"] }) {
  if (kind === "mar") return <IconPill size={16} />;
  if (kind === "vitals") return <IconActivity size={16} />;
  if (kind === "io") return <IconDroplet size={16} />;
  return <IconClock size={16} />;
}

const SHIFT_OPTIONS: ReadonlyArray<{ value: ShiftWindow; label: string }> = [
  { value: "morning", label: "07–15" },
  { value: "evening", label: "15–23" },
  { value: "night", label: "23–07" },
];

/** Keyboard-focusable shift window selector with explicit pressed state. */
function ShiftWindowButtons({
  shift,
  onChange,
}: {
  shift: ShiftWindow;
  onChange: (next: ShiftWindow) => void;
}) {
  return (
    <Group gap={4} role="group" aria-label="Shift window">
      {SHIFT_OPTIONS.map((opt) => (
        <Button
          key={opt.value}
          size="xs"
          tone={shift === opt.value ? "primary" : "secondary"}
          aria-pressed={shift === opt.value}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </Button>
      ))}
    </Group>
  );
}

/** Renders one hourly lane card in the horizontal nursing shift timeline. */
function ShiftHourColumn({ hour, items }: { hour: number; items: ShiftBrainTask[] }) {
  const hasOverdue = items.some((i) => i.status === "overdue");
  return (
    <Card
      withBorder
      padding="xs"
      style={{
        minWidth: 220,
        borderColor: hasOverdue ? "var(--mb-danger)" : undefined,
      }}
    >
      <Stack gap={6}>
        <Group justify="space-between">
          <Text size="xs" fw={700}>
            {formatHour(hour)}
          </Text>
          <Badge size="xs" tone={hasOverdue ? "danger" : "neutral"}>
            {items.length}
          </Badge>
        </Group>
        {items.length === 0 ? (
          <Text size="xs" c="dimmed">
            No scheduled items
          </Text>
        ) : (
          items.map((item) => (
            <Box
              key={item.id}
              p={6}
              style={{
                border: "1px solid var(--mb-border)",
                borderRadius: "var(--mantine-radius-xs)",
              }}
            >
              <Group gap={4} justify="space-between" wrap="wrap">
                <Group gap={4} wrap="nowrap" miw={0}>
                  <KindIcon kind={item.kind} />
                  <Text size="xs" fw={600}>
                    {item.label}
                  </Text>
                </Group>
                <Badge size="xs" tone={STATUS_TONE[item.status]} style={{ flexShrink: 0 }}>
                  {item.status === "done" ? <IconCheck size={16} /> : item.status}
                </Badge>
              </Group>
              {item.detail && (
                <Text size="xs" c="dimmed">
                  {item.detail}
                </Text>
              )}
              {item.isHighAlert && (
                <Badge size="xs" tone="danger" mt={4} leftSection={<IconAlertTriangle size={16} />}>
                  High Alert
                </Badge>
              )}
            </Box>
          ))
        )}
      </Stack>
    </Card>
  );
}

interface Props {
  marTasks?: ShiftBrainTask[];
  extraTasks?: ShiftBrainTask[];
  defaultShift?: ShiftWindow;
  defaultWeightKg?: number;
}

/**
 * Unified Nursing Shift Brain horizontal hourly timeline (`MB-282`).
 * Unifies overdue/due MAR doses, scheduled vitals, I&O checks, and nursing tasks with
 * one-click access to the High-Alert IV Infusion Calculator.
 */
export function NursingShiftBrainPanel({
  marTasks = [],
  extraTasks = [],
  defaultShift = "morning",
  defaultWeightKg,
}: Props) {
  const [shift, setShift] = useState<ShiftWindow>(defaultShift);
  const [calcOpen, { open: openCalc, close: closeCalc }] = useDisclosure(false);

  const hours = SHIFT_HOURS[shift];
  const allTasks = useMemo(() => {
    const routine = extraTasks.length > 0 ? extraTasks : buildDefaultRoutineTasks(shift);
    return [...marTasks, ...routine];
  }, [marTasks, extraTasks, shift]);

  const overdueCount = allTasks.filter((t) => t.status === "overdue").length;
  const dueCount = allTasks.filter((t) => t.status === "due").length;
  const highAlertCount = allTasks.filter((t) => t.isHighAlert).length;

  return (
    <Card withBorder padding="sm">
      <Stack gap="xs">
        <Group justify="space-between" wrap="wrap" gap="xs">
          <Group gap="xs">
            <Text size="sm" fw={700}>
              Nursing Shift Brain
            </Text>
            {overdueCount > 0 && <Badge tone="danger">Overdue: {overdueCount}</Badge>}
            <Badge tone="warning">Due: {dueCount}</Badge>
            {highAlertCount > 0 && <Badge tone="danger">High-Alert: {highAlertCount}</Badge>}
          </Group>
          <Group gap="xs">
            <ShiftWindowButtons shift={shift} onChange={setShift} />
            <Button
              size="xs"
              tone="secondary"
              leftSection={<IconCalculator size={16} />}
              onClick={openCalc}
            >
              IV Infusion Calculator
            </Button>
          </Group>
        </Group>

        <ScrollArea
          type="auto"
          offsetScrollbars
          viewportProps={{ tabIndex: 0, "aria-label": "Nursing shift hourly timeline" }}
        >
          <Group gap="xs" wrap="nowrap" align="stretch">
            {hours.map((hour) => (
              <ShiftHourColumn
                key={hour}
                hour={hour}
                items={allTasks.filter((t) => t.hour === hour)}
              />
            ))}
          </Group>
        </ScrollArea>
      </Stack>

      <IvInfusionCalculatorModal
        opened={calcOpen}
        onClose={closeCalc}
        defaultWeightKg={defaultWeightKg}
      />
    </Card>
  );
}
