/** Two-option deployment architecture picker: Standalone Single Server vs Scalable Cluster (CP-2d). */
import { Code, Group, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import type { ControlPlaneIntakeFormValues } from "@medbrains/schemas";
import { IconCheck, IconCloudComputing, IconCopy, IconServer } from "@tabler/icons-react";
import { useState } from "react";
import { type Control, type UseFormSetValue, useWatch } from "react-hook-form";
import { Alert, Badge, Button, Card } from "@/components/ui";
import {
  alignSubstrateForMode,
  DEPLOYMENT_MODES,
  type DeploymentMode,
  type DeploymentModeSpec,
  getDeploymentModeSpec,
  recommendDeploymentMode,
} from "./deployment-topology";

/** Renders one selectable deployment architecture option card. */
function TopologyOptionCard({
  spec,
  selected,
  recommended,
  onSelect,
}: {
  spec: DeploymentModeSpec;
  selected: boolean;
  recommended: boolean;
  onSelect: (mode: DeploymentMode) => void;
}) {
  const Icon = spec.id === "standalone" ? IconServer : IconCloudComputing;
  return (
    <Card padding="md" withBorder data-testid={`deployment-mode-${spec.id}`}>
      <Stack gap="xs" justify="space-between" h="100%">
        <Stack gap="xs">
          <Group justify="space-between" align="flex-start" wrap="wrap" gap="xs">
            <Group gap="xs">
              <Icon size={20} />
              <Title order={5}>{spec.title}</Title>
            </Group>
            <Group gap="xs">
              {recommended && <Badge tone="accent">Recommended</Badge>}
              {selected && <Badge tone="success">Selected</Badge>}
            </Group>
          </Group>
          <Text size="xs" fw={500}>
            {spec.subtitle}
          </Text>
          <Group gap="xs" wrap="wrap">
            {spec.highlights.map((item) => (
              <Badge key={item} tone="neutral">
                {item}
              </Badge>
            ))}
          </Group>
          <Text size="xs" c="dimmed">
            {spec.bestFor}
          </Text>
        </Stack>
        <Group justify="flex-end">
          <Button
            tone={selected ? "primary" : "secondary"}
            size="xs"
            aria-pressed={selected}
            onClick={() => onSelect(spec.id)}
          >
            {selected ? `Using ${spec.title}` : `Select ${spec.title}`}
          </Button>
        </Group>
      </Stack>
    </Card>
  );
}

/** Lets operators choose Standalone Single Server or Scalable Cluster (Kubernetes / Docker). */
export function DeploymentTopologyCard({
  mode,
  recommendedMode,
  onSelectMode,
}: {
  mode: DeploymentMode;
  recommendedMode: DeploymentMode;
  onSelectMode: (mode: DeploymentMode) => void;
}) {
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);
  const [copyErr, setCopyErr] = useState<string | null>(null);
  const active = getDeploymentModeSpec(mode);

  /** Copies a ready-to-run deployment command safely to the clipboard. */
  const copyCommand = async (cmd: string) => {
    setCopyErr(null);
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(cmd);
    } catch {
      setCopyErr("Clipboard unavailable — copy the launch command manually.");
    }
  };

  return (
    <Card padding="md" withBorder data-testid="control-plane-deployment-topology">
      <Stack gap="md">
        <Group justify="space-between" align="center" wrap="wrap" gap="xs">
          <Stack gap={2}>
            <Title order={4}>Deployment architecture</Title>
            <Text size="xs" c="dimmed">
              Choose a standalone single hospital server or a scalable Kubernetes / Docker cluster.
            </Text>
          </Stack>
          <Badge tone={active.highAvailability ? "info" : "neutral"}>
            {active.highAvailability ? "Multi-node HA cluster" : "Single-server footprint"}
          </Badge>
        </Group>
        <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
          {DEPLOYMENT_MODES.map((spec) => (
            <TopologyOptionCard
              key={spec.id}
              spec={spec}
              selected={mode === spec.id}
              recommended={recommendedMode === spec.id}
              onSelect={onSelectMode}
            />
          ))}
        </SimpleGrid>
        <Card padding="sm" withBorder data-testid="deployment-launch-commands">
          <Stack gap="sm">
            <Text size="xs" fw={600}>
              Ready-to-run launch commands for {active.title}
            </Text>
            {active.commands.map((item) => (
              <Stack key={item.command} gap={4}>
                <Group justify="space-between" align="center" wrap="wrap" gap="xs">
                  <Text size="xs" fw={500}>
                    {item.label}
                  </Text>
                  <Badge tone="neutral">{item.sourcePath}</Badge>
                </Group>
                <Group justify="space-between" align="center" wrap="wrap" gap="xs">
                  <Code>{item.command}</Code>
                  <Button
                    tone="secondary"
                    size="xs"
                    leftSection={
                      copiedCmd === item.command ? <IconCheck size={16} /> : <IconCopy size={16} />
                    }
                    onClick={() => void copyCommand(item.command)}
                  >
                    {copiedCmd === item.command ? "Copied" : "Copy"}
                  </Button>
                </Group>
              </Stack>
            ))}
            {copyErr && <Alert tone="warning">{copyErr}</Alert>}
          </Stack>
        </Card>
      </Stack>
    </Card>
  );
}

/** RHF-bound topology picker syncing Standalone vs Scalable Cluster with the Intake form. */
export function IntakeTopologyPicker({
  control,
  setValue,
  initialValues,
}: {
  control: Control<ControlPlaneIntakeFormValues>;
  setValue: UseFormSetValue<ControlPlaneIntakeFormValues>;
  initialValues: ControlPlaneIntakeFormValues;
}) {
  const [campuses, totalBeds, hasEr, substrate] = useWatch({
    control,
    name: ["campuses", "total_beds", "has_24x7_emergency", "substrate"],
  });
  const recommended = recommendDeploymentMode({
    campuses,
    total_beds: totalBeds,
    has_24x7_emergency: hasEr,
  });
  const [mode, setMode] = useState<DeploymentMode>(() => recommendDeploymentMode(initialValues));
  return (
    <DeploymentTopologyCard
      mode={mode}
      recommendedMode={recommended}
      onSelectMode={(next) => {
        setMode(next);
        setValue("substrate", alignSubstrateForMode(next, substrate));
      }}
    />
  );
}
