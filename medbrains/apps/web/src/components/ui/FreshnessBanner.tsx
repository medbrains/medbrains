import { Group, Text } from "@mantine/core";
import { IconClockExclamation, IconRefresh, IconWifiOff } from "@tabler/icons-react";
import { Alert } from "./Alert";
import { Badge } from "./Badge";
import { Button } from "./Button";
import { Tooltip } from "./Tooltip";

/** Query freshness state; never hide outages behind fake zeros. */
export type FreshnessState = "fresh" | "stale" | "outage";

export interface FreshnessBannerProps {
  state: FreshnessState;
  lastVerifiedAt?: Date | string | number | null;
  onRetry?: () => void;
  retrying?: boolean;
  subject?: string;
}

/** Format a timestamp as 24-hour `HH:MM` without locale-implicit `toLocaleString()`. */
function formatSnapshotTime(value: Date | string | number | null | undefined): string | null {
  if (value == null) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime())
    ? null
    : `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Shows `"Showing last verified snapshot from HH:MM"` + Retry when stale or offline. */
export function FreshnessBanner({
  state,
  lastVerifiedAt,
  onRetry,
  retrying = false,
  subject,
}: FreshnessBannerProps) {
  if (state === "fresh") return null;
  const hhmm = formatSnapshotTime(lastVerifiedAt);
  const copy = hhmm
    ? `Showing last verified snapshot from ${hhmm}`
    : "Unable to verify live data — no cached snapshot available.";
  const tone = state === "outage" ? "danger" : "warning";
  return (
    <Alert tone={tone} icon={<IconWifiOff size={16} />} role="status" aria-live="polite">
      <Group justify="space-between" gap="sm" wrap="wrap">
        <Group gap="xs">
          <Badge size="xs" tone={tone}>
            {state === "outage" ? "Offline" : "Stale"}
          </Badge>
          <Text size="sm">{subject ? `${subject}: ${copy}` : copy}</Text>
        </Group>
        {onRetry && (
          <Button
            size="xs"
            tone="secondary"
            rightSection={<IconRefresh size={16} />}
            loading={retrying}
            onClick={onRetry}
          >
            Retry
          </Button>
        )}
      </Group>
    </Alert>
  );
}

export interface WaitingOnBadgeProps {
  count: number;
  label: string;
  tooltip?: string;
  severity?: "warning" | "danger";
  onClick?: () => void;
}

/** Dark-Cockpit bottleneck badge: quiet at 0, actionable tooltip + drill-down when count > 0. */
export function WaitingOnBadge({
  count,
  label,
  tooltip,
  severity = "warning",
  onClick,
}: WaitingOnBadgeProps) {
  const text = `${count} ${label}`;
  if (count <= 0) {
    return (
      <Badge tone="neutral" variant="outline" data-state="quiet">
        {text}
      </Badge>
    );
  }
  const icon = <IconClockExclamation size={16} />;
  const control = onClick ? (
    <Button
      size="compact-xs"
      tone={severity === "danger" ? "danger" : "tertiary"}
      leftSection={icon}
      data-state="alert"
      onClick={onClick}
    >
      {text}
    </Button>
  ) : (
    <Badge tone={severity} variant="light" leftSection={icon} data-state="alert">
      {text}
    </Badge>
  );
  return <Tooltip label={tooltip ?? `Inspect ${text}`}>{control}</Tooltip>;
}
