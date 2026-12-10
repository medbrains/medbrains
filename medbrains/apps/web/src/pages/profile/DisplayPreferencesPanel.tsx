import { Group, Stack, Text } from "@mantine/core";
import { useState } from "react";
import { Button, Card, SegmentedControl, Switch } from "@/components/ui";
import * as dp from "@/lib/display-preferences";

const DENSITIES = ["Compact", "Comfortable", "Spacious"].map((label) => ({
  value: label.toLowerCase(),
  label,
}));
const SCALES = ["100", "112", "125"].map((v) => ({ value: v, label: `${v}%` }));

/** Per-device display density and accessibility settings panel (MB-18, MB-20). */
export function DisplayPreferencesPanel() {
  const [p, setP] = useState<dp.DisplayPreferences>(dp.loadDisplayPreferences);
  /** Persist a partial preference update and apply DOM tokens immediately. */
  const set = (patch: Partial<dp.DisplayPreferences>) => {
    const next = { ...p, ...patch };
    setP(next);
    dp.saveDisplayPreferences(next);
  };
  return (
    <Card withBorder padding="lg" data-testid="display-preferences-panel">
      <Group justify="space-between" mb="sm">
        <Text fw={600}>Display &amp; accessibility</Text>
        <Button tone="ghost" size="xs" onClick={() => set(dp.DEFAULT_DISPLAY_PREFERENCES)}>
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
            data={DENSITIES}
            value={p.density}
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
            value={p.fontScale}
            onChange={(v) => set({ fontScale: v as dp.FontScale })}
          />
        </Group>
        <Switch
          label="Reduce motion"
          checked={p.reducedMotion}
          onChange={(e) => set({ reducedMotion: e.currentTarget.checked })}
        />
        <Switch
          label="High contrast"
          checked={p.highContrast}
          onChange={(e) => set({ highContrast: e.currentTarget.checked })}
        />
      </Stack>
    </Card>
  );
}
