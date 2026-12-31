import { Box, Group, Stack, Text } from "@mantine/core";
import { useAuthStore } from "@medbrains/stores";
import type { MyShiftResponse } from "@medbrains/types";
import { IconFilter, IconKey } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { Badge, Button, Input } from "@/components/ui";
import { hrService } from "@/services/hr.service";
import styles from "./launcher.module.scss";

/** Time-of-day greeting prefix based on local clock hour. */
function greetingPrefix(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/** Formats a role code like `super_admin` as readable sentence-case label. */
function formatRole(role: string): string {
  return role
    .split("_")
    .map((p) => (p ? p.charAt(0).toUpperCase() + p.slice(1) : ""))
    .join(" ");
}

/** Formats today's rostered shift hours, or `null` when not rostered. */
function formatDutyLabel(shift: MyShiftResponse | null | undefined): string | null {
  const start = shift?.scheduled?.start_time;
  const end = shift?.scheduled?.end_time;
  return start && end ? `On duty ${start}–${end}` : null;
}

/**
 * Stitch-designed workspace context bar at the top of `/home`: live status
 * indicator, personalised greeting + role + department + duty + date, quick
 * app/favourite filter, and direct Signature & passkeys shortcut.
 */
export function LauncherHeader({
  query,
  onQueryChange,
}: {
  query: string;
  onQueryChange: (val: string) => void;
}) {
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const { data: shift } = useQuery({
    queryKey: ["my-shift"],
    queryFn: () => hrService.getMyShift(),
    retry: false,
    enabled: Boolean(user),
  });
  const now = new Date();
  const dateText = now.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const displayName = user?.full_name || user?.username;
  const deptLabel = user?.department_names?.filter(Boolean).join(", ") || null;
  const dutyLabel = formatDutyLabel(shift);
  const securityPath = user?.role === "doctor" ? "/doctor/profile" : "/profile";

  return (
    <Box className={styles.contextBar}>
      <Stack gap={4}>
        <Group gap={8} align="center">
          <Box component="span" className={styles.liveDot} aria-hidden />
          <Text size="xs" fw={600} c="dimmed" ff="monospace">
            MedBrains Hospital OS
          </Text>
        </Group>
        <Group gap="xs" align="center" wrap="wrap">
          <Text fz="lg" fw={700} lh={1.2}>
            {displayName
              ? `${greetingPrefix(now.getHours())}, ${displayName}`
              : "Clinical workspace"}
          </Text>
          {user?.role && (
            <Badge size="xs" tone="neutral">
              {formatRole(user.role)}
            </Badge>
          )}
          {deptLabel && (
            <Badge size="xs" tone="neutral">
              {deptLabel}
            </Badge>
          )}
          {dutyLabel && (
            <Badge size="xs" tone="info">
              {dutyLabel}
            </Badge>
          )}
          <Text size="xs" c="dimmed" ff="monospace">
            {dateText}
          </Text>
        </Group>
      </Stack>

      <Group gap="xs" align="center" wrap="wrap">
        <Box className={styles.filterInput}>
          <Input
            size="xs"
            leftSection={<IconFilter size={16} />}
            aria-label="Filter apps and favourites"
            placeholder="Filter apps & favourites..."
            value={query}
            onChange={(e) => onQueryChange(e.currentTarget.value)}
          />
        </Box>
        {user && (
          <Button
            size="xs"
            tone="secondary"
            leftSection={<IconKey size={16} />}
            onClick={() => navigate(securityPath)}
          >
            Signature &amp; passkeys
          </Button>
        )}
      </Group>
    </Box>
  );
}
