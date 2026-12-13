import { Box, Group, Stack, Text } from "@mantine/core";
import {
  SpotlightAction,
  SpotlightActionsGroup,
  SpotlightActionsList,
  SpotlightEmpty,
  SpotlightFooter,
} from "@mantine/spotlight";
import { IconCornerDownLeft } from "@tabler/icons-react";
import type { SpotlightEntry } from "./SpotlightProvider";
import styles from "./SpotlightProvider.module.scss";

/** Props for the grouped Spotlight results list with async patient lookup status. */
export interface SpotlightResultsProps {
  query: string;
  grouped: ReadonlyMap<string, readonly SpotlightEntry[]>;
  isSearchingPatients: boolean;
  patientSearchError: boolean;
  onSelect: (path: string) => void;
}

/** Render grouped Spotlight actions plus bounded status feedback for live patient search. */
export function SpotlightResults({
  query,
  grouped,
  isSearchingPatients,
  patientSearchError,
  onSelect,
}: SpotlightResultsProps) {
  const hasEntries = grouped.size > 0;
  return (
    <SpotlightActionsList>
      {!hasEntries && !isSearchingPatients ? (
        <SpotlightEmpty className={styles.empty}>
          {patientSearchError
            ? "Patient search is temporarily unavailable. Try again in a moment."
            : `No results for "${query}"`}
        </SpotlightEmpty>
      ) : (
        [...grouped.entries()].map(([group, entries]) => (
          <SpotlightActionsGroup key={group} label={group} className={styles.actionsGroup}>
            {entries.map((entry) => (
              <SpotlightAction
                key={entry.id}
                className={styles.action}
                onClick={() => onSelect(entry.path)}
              >
                <Group gap="md" wrap="nowrap" align="center">
                  <Box className={styles.actionIcon}>{entry.icon}</Box>
                  <Stack gap={0}>
                    <Text className={styles.actionLabel}>{entry.label}</Text>
                    <Text className={styles.actionDescription}>{entry.description}</Text>
                  </Stack>
                </Group>
              </SpotlightAction>
            ))}
          </SpotlightActionsGroup>
        ))
      )}
      {isSearchingPatients ? (
        <Text size="xs" c="dimmed" px="md" py="xs" role="status" aria-live="polite">
          Searching patients…
        </Text>
      ) : null}
      {hasEntries && patientSearchError ? (
        <Text size="xs" c="dimmed" px="md" py="xs" role="status" aria-live="polite">
          Patient search is temporarily unavailable.
        </Text>
      ) : null}
    </SpotlightActionsList>
  );
}

/** Keyboard shortcut legend rendered at the bottom of the command spotlight. */
export function SpotlightKeyHints() {
  const hints = [
    [<IconCornerDownLeft key="r" size={16} stroke={1.5} />, "select"],
    ["↑↓", "navigate"],
    ["esc", "close"],
  ] as const;
  return (
    <SpotlightFooter className={styles.footer}>
      <Group gap="lg">
        {hints.map(([key, label]) => (
          <Box component="span" key={label} className={styles.footerHint}>
            <Box component="span" className={styles.footerKbd}>
              {key}
            </Box>
            <Text size="xs" c="dimmed">
              {label}
            </Text>
          </Box>
        ))}
      </Group>
    </SpotlightFooter>
  );
}
