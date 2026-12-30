import { Group, Stack, Text, Title } from "@mantine/core";
import type { ReactNode } from "react";

interface LauncherSectionProps {
  title: string;
  /** The page's own heading ("Waiting for you") is a level-1 display title; the rest are h2. */
  isPageHeading?: boolean;
  /** One muted line on the right of the heading. */
  aside?: string;
  /** Optional right-side interactive controls (e.g. category filters). */
  rightControl?: ReactNode;
  children: ReactNode;
}

/** A launcher section: heading, muted metadata or controls beside it, then the content. */
export function LauncherSection({
  title,
  isPageHeading,
  aside,
  rightControl,
  children,
}: LauncherSectionProps) {
  return (
    <Stack gap="sm" component="section" aria-label={title}>
      <Group justify="space-between" align="center" gap="xs" wrap="wrap">
        <Group gap="sm" align="baseline" wrap="wrap">
          {isPageHeading ? (
            <Title order={1} fz="h1" fw={600} ff="var(--mb-font-display)">
              {title}
            </Title>
          ) : (
            <Title order={2} fz="h4" fw={600}>
              {title}
            </Title>
          )}
          {aside && !isPageHeading && (
            <Text size="xs" c="dimmed">
              {aside}
            </Text>
          )}
        </Group>
        {aside && isPageHeading && (
          <Text size="xs" c="dimmed" ff="monospace">
            {aside}
          </Text>
        )}
        {rightControl}
      </Group>
      {children}
    </Stack>
  );
}
