/** Deployment topology switcher and 1-click deploy kit download bar for Cloud & bare metal (CP-2d.2). */
import { Group } from "@mantine/core";
import type { InfraSizingInput } from "@medbrains/api/modules/control-plane";
import { IconDownload } from "@tabler/icons-react";
import { useState } from "react";
import { Badge, Button, Checkbox, SegmentedControl } from "@/components/ui";
import { buildDeployKit, downloadTextFile } from "./deploy-kit";
import type { DeploymentMode } from "./deployment-topology";

const DEPLOY_MODE_OPTIONS = [
  { value: "standalone", label: "Standalone single server" },
  { value: "scalable_cluster", label: "Scalable cluster (K8s / Docker)" },
];

/** Switches Cloud & bare-metal sizing between Standalone single server and Scalable HA cluster. */
export function DeployModeToggle({
  mode,
  onChange,
}: {
  mode: DeploymentMode;
  onChange: (next: DeploymentMode) => void;
}) {
  return (
    <SegmentedControl
      fullWidth
      value={mode}
      onChange={(v) => onChange(v === "scalable_cluster" ? "scalable_cluster" : "standalone")}
      data={DEPLOY_MODE_OPTIONS}
      aria-label="Deployment topology mode"
    />
  );
}

/** Renders the 1-click hospital deploy kit download bar (.env or Helm values.yaml). */
export function DeployKitDownloadBar({
  mode,
  getFacilityName,
  getScale,
}: {
  mode: DeploymentMode;
  getFacilityName: () => string;
  getScale: () => InfraSizingInput;
}) {
  const [includeStalwart, setIncludeStalwart] = useState(false);
  const [downloaded, setDownloaded] = useState<string | null>(null);
  const kitLabel =
    mode === "scalable_cluster" ? "Download Helm values.yaml" : "Download standalone .env";

  /** Generates and downloads the selected hospital deployment kit file. */
  const handleDownload = () => {
    const kit = buildDeployKit({
      mode,
      facilityName: getFacilityName(),
      scale: getScale(),
      includeStalwartMail: includeStalwart,
    });
    if (downloadTextFile(kit.filename, kit.content)) setDownloaded(kit.filename);
  };

  return (
    <Group justify="space-between" align="center" wrap="wrap" gap="sm">
      <Checkbox
        label="Include opt-in Hardened Stalwart mail notes"
        checked={includeStalwart}
        onChange={(e) => setIncludeStalwart(e.currentTarget.checked)}
      />
      <Group gap="xs">
        {downloaded && <Badge tone="success">Downloaded {downloaded}</Badge>}
        <Button
          tone="secondary"
          size="xs"
          leftSection={<IconDownload size={16} />}
          onClick={handleDownload}
        >
          {kitLabel}
        </Button>
      </Group>
    </Group>
  );
}
