import { Box, Group, Text, UnstyledButton } from "@mantine/core";
import { IconStarFilled } from "@tabler/icons-react";
import { Link } from "react-router";
import { IconButton } from "@/components/ui";
import styles from "./launcher.module.scss";

interface FavouriteChipProps {
  label: string;
  path: string;
  /** The app the screen belongs to, shown muted after its name. */
  app?: string;
  /** The star's accessible name: it takes the screen off favourites. */
  unstarLabel: string;
  /** A star change is in flight: the star waits, so a double click sends one. */
  isUnstarPending: boolean;
  onUnstar: () => void;
}

/**
 * Stitch Carbon favourite chip: purple star button (44px touch target) paired
 * with the screen's name and muted app label as a compact inline card.
 */
export function FavouriteChip(props: FavouriteChipProps) {
  const { label, path, app, unstarLabel, isUnstarPending, onUnstar } = props;
  const appLine = app && !app.toLowerCase().startsWith(label.toLowerCase()) ? app : undefined;
  return (
    <Box className={styles.chipCard}>
      <Group gap={0} wrap="nowrap">
        <IconButton
          tone="accent"
          size="xl"
          aria-label={unstarLabel}
          disabled={isUnstarPending}
          onClick={onUnstar}
        >
          <IconStarFilled size={15} />
        </IconButton>
        <UnstyledButton component={Link} to={path} className={styles.chipLink}>
          <Text size="sm" fw={600} span>
            {label}
          </Text>
          {appLine && (
            <Text size="xs" c="dimmed" span>
              · {appLine}
            </Text>
          )}
        </UnstyledButton>
      </Group>
    </Box>
  );
}
