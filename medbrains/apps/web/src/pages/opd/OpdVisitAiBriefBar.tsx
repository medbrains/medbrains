import { Box, Collapse, Group, Stack, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconAlertTriangle, IconChevronDown, IconChevronUp } from "@tabler/icons-react";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { AiLabel, AiOrb, AiThinkingLoader, Alert, Badge, Button, toast } from "@/components/ui";
import { useAiEnabled } from "@/hooks/useAiEnabled";
import { type AiOpdVisitBrief, aiClinicalService } from "@/services/ai.service";

/**
 * Collapsible 15-second OPD pre-visit clinical brief ("Catch me up").
 * Zero background calls until clicked; completely hidden when hospital AI is off.
 */
export function OpdVisitAiBriefBar({ patientId }: { patientId: string }) {
  const { enabled } = useAiEnabled();
  const [opened, { toggle, open }] = useDisclosure(false);
  const [brief, setBrief] = useState<AiOpdVisitBrief | null>(null);

  const briefMutation = useMutation({
    mutationFn: () => aiClinicalService.getOpdVisitBrief(patientId),
    onSuccess: (res) => {
      setBrief(res);
      open();
    },
    onError: (err: Error) => toast.error(err.message, { title: "Could not load brief" }),
  });

  if (!enabled) return null;

  /** Loads brief on first open, or toggles visibility once fetched. */
  const handleToggle = () => {
    if (!brief && !briefMutation.isPending) {
      open();
      briefMutation.mutate();
      return;
    }
    toggle();
  };

  return (
    <Box ml="auto">
      <Group gap="xs" justify="flex-end">
        <Button
          size="xs"
          tone="ghost"
          leftSection={
            <AiOrb variant="halo" size={16} state={briefMutation.isPending ? "thinking" : "idle"} />
          }
          rightSection={opened ? <IconChevronUp size={13} /> : <IconChevronDown size={13} />}
          onClick={handleToggle}
        >
          15-sec AI Brief
        </Button>
      </Group>

      <Collapse expanded={opened}>
        <Stack gap="xs" mt="xs">
          <Group gap="xs" justify="space-between">
            <Group gap="xs">
              <AiLabel />
              <Text size="xs" c="dimmed">
                Chart summary for clinician review
              </Text>
            </Group>
            {brief && (
              <Button
                size="compact-xs"
                tone="ghost"
                loading={briefMutation.isPending}
                onClick={() => briefMutation.mutate()}
              >
                Refresh
              </Button>
            )}
          </Group>

          {briefMutation.isPending && (
            <AiThinkingLoader
              variant="glass"
              size={20}
              label="Reviewing diagnoses, active meds & abnormal labs…"
            />
          )}

          {brief && !briefMutation.isPending && (
            <Stack gap={6}>
              {brief.headline && (
                <Text size="sm" fw={600}>
                  {brief.headline}
                </Text>
              )}
              {brief.bullets.map((bullet) => (
                <Text key={bullet} size="xs">
                  • {bullet}
                </Text>
              ))}
              {brief.watch_outs.length > 0 && (
                <Alert tone="warning" icon={<IconAlertTriangle size={14} />} title="Watch-outs">
                  {brief.watch_outs.join(" · ")}
                </Alert>
              )}
              {brief.restricted_entries_not_shown > 0 && (
                <Badge size="xs" tone="neutral">
                  {`${brief.restricted_entries_not_shown} restricted record(s) excluded`}
                </Badge>
              )}
            </Stack>
          )}
        </Stack>
      </Collapse>
    </Box>
  );
}
