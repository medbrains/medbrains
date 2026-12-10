import { Checkbox, Group, SimpleGrid, Stack, Text, TextInput } from "@mantine/core";
import type { ReviewOfSystems as ROSType } from "@medbrains/types";
import { useState } from "react";
import { Button } from "@/components/ui";
import { useClinicalSetting } from "./useClinicalSetting";

/** Standard note written to untouched systems by "Mark all normal" (MB-23). */
export const NORMAL_ROS_NOTE = "Normal / no abnormality detected";

interface ReviewOfSystemsProps {
  data: ROSType;
  canUpdate: boolean;
  onUpdate: (ros: ROSType) => void;
}

/** Default ROS systems — used when no hospital config exists */
const DEFAULT_ROS_SYSTEMS: { key: string; label: string }[] = [
  { key: "constitutional", label: "Constitutional" },
  { key: "eyes", label: "Eyes" },
  { key: "ent", label: "ENT (Ears/Nose/Throat)" },
  { key: "cardiovascular", label: "Cardiovascular" },
  { key: "respiratory", label: "Respiratory" },
  { key: "gi", label: "Gastrointestinal" },
  { key: "genitourinary", label: "Genitourinary" },
  { key: "musculoskeletal", label: "Musculoskeletal" },
  { key: "skin", label: "Skin / Integumentary" },
  { key: "neurological", label: "Neurological" },
  { key: "psychiatric", label: "Psychiatric" },
  { key: "endocrine", label: "Endocrine" },
  { key: "hematologic", label: "Hematologic / Lymphatic" },
  { key: "allergic_immunologic", label: "Allergic / Immunologic" },
];

/** Load ROS systems from hospital settings, fall back to defaults */
function useRosSystems(): { key: string; label: string }[] {
  const custom = useClinicalSetting("ros_systems");
  if (Array.isArray(custom)) return custom as { key: string; label: string }[];
  return DEFAULT_ROS_SYSTEMS;
}

/** Fill untouched ROS systems as normal without overwriting clinician-edited fields. */
export function markUntouchedRosNormal(
  data: ROSType,
  systems: readonly { key: string }[],
): ROSType {
  const next: ROSType = { ...data };
  for (const { key } of systems) {
    if (!data[key] || (!data[key]?.abnormal && !data[key]?.details?.trim())) {
      next[key] = { abnormal: false, details: NORMAL_ROS_NOTE };
    }
  }
  return next;
}

/** Review of Systems checklist with a one-click "Mark all normal" shortcut and undo. */
export function ReviewOfSystems({ data, canUpdate, onUpdate }: ReviewOfSystemsProps) {
  const ROS_SYSTEMS = useRosSystems();
  const [undoSnapshot, setUndoSnapshot] = useState<ROSType | null>(null);

  const toggle = (key: string) => {
    const current = data[key];
    const abnormal = !current?.abnormal;
    const details = current?.details === NORMAL_ROS_NOTE ? "" : (current?.details ?? "");
    onUpdate({
      ...data,
      [key]: { abnormal, details },
    });
  };

  const setDetails = (key: string, details: string) => {
    const current = data[key];
    onUpdate({
      ...data,
      [key]: { abnormal: current?.abnormal ?? true, details },
    });
  };

  const abnormalCount = ROS_SYSTEMS.filter((s) => data[s.key]?.abnormal).length;
  const hasAny = undoSnapshot !== null || ROS_SYSTEMS.some((s) => Boolean(data[s.key]));
  /** Fill every untouched system as normal and save a snapshot for one-click undo. */
  const markNormal = () => {
    setUndoSnapshot(data);
    onUpdate(markUntouchedRosNormal(data, ROS_SYSTEMS));
  };
  /** Undo the last "Mark all normal" fill, or clear all entries if none was snapshotted. */
  const clearAll = () => {
    onUpdate(undoSnapshot ?? {});
    setUndoSnapshot(null);
  };

  return (
    <Stack gap="sm">
      <Group justify="space-between" wrap="wrap" gap="xs">
        <Text size="sm" fw={600}>
          Review of Systems{abnormalCount > 0 ? ` (${abnormalCount} abnormal)` : ""}
        </Text>
        {canUpdate && (
          <Group gap="xs">
            <Button tone="secondary" size="xs" onClick={markNormal}>
              Mark all normal
            </Button>
            {hasAny && (
              <Button tone="ghost" size="xs" onClick={clearAll}>
                Clear all
              </Button>
            )}
          </Group>
        )}
      </Group>
      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs">
        {ROS_SYSTEMS.map((sys) => {
          const val = data[sys.key];
          return (
            <Stack key={sys.key} gap={4}>
              <Checkbox
                label={sys.label}
                checked={val?.abnormal ?? false}
                onChange={() => toggle(sys.key)}
                size="sm"
                disabled={!canUpdate}
                color="danger"
              />
              {val?.abnormal && (
                <TextInput
                  placeholder={`Details for ${sys.label}...`}
                  value={val.details ?? ""}
                  onChange={(e) => setDetails(sys.key, e.currentTarget.value)}
                  size="xs"
                  ml={28}
                  disabled={!canUpdate}
                />
              )}
              {!val?.abnormal && val?.details && (
                <Text size="xs" c="dimmed" ml={28}>
                  {val.details}
                </Text>
              )}
            </Stack>
          );
        })}
      </SimpleGrid>
    </Stack>
  );
}
