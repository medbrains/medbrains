import { Box } from "@mantine/core";
import { Button } from "@/components/ui";
import styles from "@/components/ui/workbench-strip.module.scss";

/** Stitch 1-click ward filter chip bar (`All Wards` + each active hospital ward). */
export function WardChipBar({
  wards,
  activeWard,
  onSelect,
}: {
  wards: ReadonlyArray<{ value: string; label: string }>;
  activeWard: string | null;
  onSelect: (wardId: string | null) => void;
}) {
  if (wards.length === 0) return null;
  return (
    <Box className={styles.chipRow} role="group" aria-label="Filter by ward">
      <Button
        size="xs"
        tone={activeWard === null ? "primary" : "secondary"}
        onClick={() => onSelect(null)}
      >
        All Wards
      </Button>
      {wards.map((w) => (
        <Button
          key={w.value}
          size="xs"
          tone={activeWard === w.value ? "primary" : "secondary"}
          onClick={() => onSelect(activeWard === w.value ? null : w.value)}
        >
          {w.label}
        </Button>
      ))}
    </Box>
  );
}
