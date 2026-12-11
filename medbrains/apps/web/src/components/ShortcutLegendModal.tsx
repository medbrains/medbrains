import { Group, Kbd, Stack, Text } from "@mantine/core";
import { Modal } from "@/components/ui";
import { NAV_CHORDS } from "@/hooks/useNavChords";

/** Compact keyboard shortcut legend modal opened by pressing `?`. */
export function ShortcutLegendModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  return (
    <Modal opened={opened} onClose={onClose} title="Keyboard shortcuts" size="sm">
      <Stack gap="xs">
        <Group justify="space-between">
          <Text size="sm">Command palette</Text>
          <Kbd>Ctrl/⌘ + K</Kbd>
        </Group>
        {NAV_CHORDS.map((c) => (
          <Group key={c.key} justify="space-between">
            <Text size="sm">{c.label}</Text>
            <Kbd>G then {c.key.toUpperCase()}</Kbd>
          </Group>
        ))}
      </Stack>
    </Modal>
  );
}
