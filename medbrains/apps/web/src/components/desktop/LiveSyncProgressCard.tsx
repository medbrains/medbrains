import { Group, Progress, Stack, Text } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui";
import { desktopInvoke } from "@/lib/desktop-runtime";

/** Step-by-step live progress reported by `desktop_live_sync_progress` during DB copy. */
export interface LiveSyncProgress {
  step: number;
  total_steps: number;
  percent: number;
  message: string;
}

/** Poll live step-by-step progress while `desktop_seed_from_live_db` is running. */
const readLiveSyncProgress = () =>
  desktopInvoke<LiveSyncProgress | null>("desktop_live_sync_progress");

/** Live progress bar and step status displayed while copying & restoring the live hospital DB. */
export function LiveSyncProgressCard({ active }: { active: boolean }) {
  const { data } = useQuery({
    queryKey: ["desktop-live-sync-progress"],
    queryFn: readLiveSyncProgress,
    enabled: active,
    refetchInterval: 400,
    retry: false,
  });
  if (!active) return null;
  const step = data?.step ?? 1;
  const total = data?.total_steps ?? 5;
  const percent = data?.percent ?? 10;
  const message = data?.message ?? "Connecting to hospital server…";
  return (
    <Stack gap={6} role="status" aria-live="polite">
      <Group justify="space-between" gap="xs">
        <Badge tone="info">
          Step {step} of {total}
        </Badge>
        <Text size="xs" fw={600}>
          {percent}%
        </Text>
      </Group>
      <Progress value={percent} animated aria-label="Live database copy progress" />
      <Text size="xs" c="var(--mb-text-secondary)">
        {message}
      </Text>
    </Stack>
  );
}
