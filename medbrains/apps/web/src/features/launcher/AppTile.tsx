import { Box, Text, UnstyledButton } from "@mantine/core";
import { Link } from "react-router";
import { resolveIcon } from "@/config/navigation";
import styles from "./launcher.module.scss";

interface AppTileProps {
  label: string;
  path: string;
  /** Tabler icon name for the app. */
  icon: string;
}

/**
 * Stitch Carbon app tile: recessed icon badge above bold app name, whole tile a link.
 * Strictly icon and name only (counts live in Waiting for you).
 */
export function AppTile({ label, path, icon }: AppTileProps) {
  return (
    <Box className={styles.appCard}>
      <UnstyledButton component={Link} to={path} className={styles.appLink}>
        <Box className={styles.appIconBox} aria-hidden>
          {resolveIcon(icon, 26, 1.5)}
        </Box>
        <Text size="sm" fw={600} lineClamp={2}>
          {label}
        </Text>
      </UnstyledButton>
    </Box>
  );
}
