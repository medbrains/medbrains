import { Group, Stack, Text } from "@mantine/core";
import { IconRestore } from "@tabler/icons-react";
import { useState } from "react";
import { Button, Card, SegmentedControl, Switch } from "@/components/ui";
import * as dp from "@/lib/display-preferences";

const DENSITY = ["compact", "comfortable", "spacious"];
const SCALES = ["100", "112", "125"].map((v) => ({ value: v, label: `${v}%` }));

/** Per-device display density and accessibility settings panel (MB-18, MB-20). */
export function DisplayPreferencesPanel() {
  const [prefs, setPrefs] = useState<dp.DisplayPreferences>(dp.loadDisplayPreferences);
  /** Persist a partial preference update and apply DOM tokens immediately. */
  const set = (patch: Partial<dp.DisplayPreferences>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    dp.saveDisplayPreferences(next);
  };
  return (
    <Card withBorder padding="lg" data-testid="display-preferences-panel">
      <Group justify="space-between" mb="sm">
        <Text fw={600}>Display &amp; accessibility</Text>
        <Button
          tone="ghost"
          size="xs"
          leftSection={<IconRestore size={16} />}
          onClick={() => set(dp.DEFAULT_DISPLAY_PREFERENCES)}
        >
          Reset defaults
        </Button>
      </Group>
      <Stack gap="sm">
        <Group justify="space-between" wrap="wrap" gap="sm">
          <Text size="sm" id="density-lbl">
            Information density
          </Text>
          <SegmentedControl
            aria-labelledby="density-lbl"
            data={DENSITY.map((v) => ({ value: v, label: v.charAt(0).toUpperCase() + v.slice(1) }))}
            value={prefs.density}
            onChange={(v) => set({ density: v as dp.DensityMode })}
          />
        </Group>
        <Group justify="space-between" wrap="wrap" gap="sm">
          <Text size="sm" id="scale-lbl">
            Text scale
          </Text>
          <SegmentedControl
            aria-labelledby="scale-lbl"
            data={SCALES}
            value={prefs.fontScale}
            onChange={(v) => set({ fontScale: v as dp.FontScale })}
          />
        </Group>
        <Switch
          label="Reduce motion (disable animations)"
          checked={prefs.reducedMotion}
          onChange={(e) => set({ reducedMotion: e.currentTarget.checked })}
        />
        <Switch
          label="High contrast (stronger borders and focus)"
          checked={prefs.highContrast}
          onChange={(e) => set({ highContrast: e.currentTarget.checked })}
        />
      </Stack>
    </Card>
  );
}
