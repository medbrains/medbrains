/** AI Hospital Discovery Copilot bar with plain-English setup and 1-click presets (CP-2b.1). */
import { Group, Stack, Text, Title } from "@mantine/core";
import type { ControlPlaneIntakeFormValues } from "@medbrains/schemas";
import { IconBolt, IconSparkles } from "@tabler/icons-react";
import { useState } from "react";
import { AiOrb, Badge, Button, Card, Input } from "@/components/ui";
import { HOSPITAL_PRESETS, parseHospitalPrompt } from "./ai-discovery";

interface AiCopilotBarProps {
  busy: boolean;
  canEvaluate: boolean;
  onApplyProfile: (patch: Partial<ControlPlaneIntakeFormValues>, autoRun: boolean) => void;
}

/** Renders a plain-English AI discovery prompt and 1-click spin-up presets. */
export function AiCopilotBar({ busy, canEvaluate, onApplyProfile }: AiCopilotBarProps) {
  const [prompt, setPrompt] = useState("");
  const [reasons, setReasons] = useState<string[]>([]);

  /** Parses the hospital description and fills + evaluates the discovery form. */
  const runCopilot = () => {
    const trimmed = prompt.trim();
    if (!trimmed) return;
    const parsed = parseHospitalPrompt(trimmed);
    setReasons(parsed.reasons);
    onApplyProfile(parsed.values, canEvaluate);
  };

  return (
    <Card padding="md" withBorder data-testid="control-plane-ai-copilot">
      <Stack gap="sm">
        <Group justify="space-between" wrap="wrap" gap="xs">
          <Group gap="xs">
            <AiOrb
              variant="halo"
              state={busy ? "thinking" : reasons.length > 0 ? "done" : "idle"}
              size={28}
              label="AI hospital architect"
            />
            <Stack gap={0}>
              <Title order={4}>AI Hospital Architect</Title>
              <Text size="xs" c="dimmed">
                Describe your hospital in one sentence or pick a preset to auto-fill bricks,
                compliance tracks, hardware BOM, and go-live SOPs.
              </Text>
            </Stack>
          </Group>
          <Badge tone="accent">Offline-safe AI</Badge>
        </Group>

        <Group align="flex-end" gap="sm" wrap="nowrap">
          <Input
            label="Describe your hospital"
            placeholder="e.g. 120-bed multi-specialty hospital with 16 ICU beds, 4 OTs, 24x7 ER, pharmacy, lab, and PACS on Azure"
            value={prompt}
            onChange={(e) => setPrompt(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                runCopilot();
              }
            }}
            style={{ flex: 1 }}
          />
          <Button
            tone="accent"
            leftSection={<IconSparkles size={16} />}
            onClick={runCopilot}
            loading={busy}
            disabled={!prompt.trim()}
          >
            Auto-configure
          </Button>
        </Group>

        <Group gap="xs" wrap="wrap">
          {HOSPITAL_PRESETS.map((preset) => (
            <Button
              key={preset.id}
              size="xs"
              tone="tertiary"
              leftSection={<IconBolt size={16} />}
              onClick={() => {
                setReasons([`Preset: ${preset.summary}`]);
                onApplyProfile(preset.values, canEvaluate);
              }}
            >
              {preset.label}
            </Button>
          ))}
        </Group>

        {reasons.length > 0 && (
          <Group gap="xs" wrap="wrap">
            {reasons.map((r) => (
              <Badge key={r} tone="accent">
                {r}
              </Badge>
            ))}
          </Group>
        )}
      </Stack>
    </Card>
  );
}
