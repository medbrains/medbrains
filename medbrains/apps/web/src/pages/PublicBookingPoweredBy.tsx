import { Anchor, Box, Group, Stack, Text } from "@mantine/core";
import { IconExternalLink } from "@tabler/icons-react";
import type { ReactNode } from "react";

/** Campaign-tagged marketing URL for clinics discovering MedBrains via patient booking pages. */
export const POWERED_BY_URL =
  "https://www.medbrains.in/clinic-token-management-system?utm_source=public_booking&utm_medium=powered_by";

/**
 * Subtle attribution footer shown on standalone clinic/hospital public booking pages.
 * Turns patient appointment traffic into direct, zero-commission MedBrains discovery.
 */
export function PublicBookingPoweredBy() {
  return (
    <Box component="footer" aria-label="Platform attribution" mt="auto" pt="md">
      <Group gap={6} justify="center" wrap="wrap">
        <Text size="xs" c="var(--mb-text-secondary)">
          Powered by
        </Text>
        <Anchor
          href={POWERED_BY_URL}
          target="_blank"
          rel="noopener noreferrer"
          size="xs"
          fw={600}
          style={{ display: "inline-flex", alignItems: "center", gap: 4, minHeight: 24 }}
        >
          <span>MedBrains</span>
          <IconExternalLink size={16} aria-hidden="true" />
        </Anchor>
        <Text size="xs" c="var(--mb-text-secondary)">
          · Standalone online booking &amp; offline-first Hospital OS
        </Text>
      </Group>
    </Box>
  );
}

/** Centered standalone layout frame for clinic appointment booking with platform attribution. */
export function PublicBookingFrame({ children }: { children: ReactNode }) {
  return (
    <Stack align="center" gap="md" p="lg" mx="auto" maw={520} mih="100vh">
      {children}
      <PublicBookingPoweredBy />
    </Stack>
  );
}
