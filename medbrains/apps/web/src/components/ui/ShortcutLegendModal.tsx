import { Group, Kbd, Stack, Text } from "@mantine/core";
import { NAV_CHORDS } from "@/hooks/useNavChords";
import { Modal } from "./Modal";

/** Compact keyboard shortcut legend modal opened by pressing `?`. */
export function ShortcutLegendModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const rows: readonly [string, string][] = [
    ["Command palette", "Ctrl/⌘ + K"],
    ...NAV_CHORDS.map((c): [string, string] => [c.label, `G then ${c.key.toUpperCase()}`]),
  ];
  return (
    <Modal opened={opened} onClose={onClose} title="Keyboard shortcuts" size="sm">
      <Stack gap="xs">
        {rows.map(([l, k]) => (
          <Group key={l} justify="space-between">
            <Text size="sm">{l}</Text>
            <Kbd>{k}</Kbd>
          </Group>
        ))}
      </Stack>
    </Modal>
  );
}
