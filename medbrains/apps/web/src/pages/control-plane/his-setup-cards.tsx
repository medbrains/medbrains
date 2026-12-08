/** Branding/logo upload and 1-click clinical setup cards for Control Plane Studio (CP-2b.2). */
import { FileButton, Group, Image, Stack, Text, Title } from "@mantine/core";
import { useHasPermission } from "@medbrains/stores";
import { P } from "@medbrains/types";
import { IconCreditCard, IconPhoto, IconStethoscope, IconUpload } from "@tabler/icons-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { Alert, Badge, Button, Card, Input } from "@/components/ui";
import {
  useHisCompletenessQuery,
  useSaveHospitalBrandingMutation,
  useSeedClinicalSetupMutation,
} from "./his-setup.queries";

const MAX_LOGO_BYTES = 200 * 1024;
const SEEDABLE = new Set(["opd", "ipd", "pharmacy", "lab", "radiology", "billing"]);

/** Renders a consistent success or error banner for Control Plane HIS setup mutations. */
export function SetupFeedback({
  ok,
  okTitle,
  okBody,
  err,
  errTitle,
}: {
  ok: boolean;
  okTitle: string;
  okBody: string;
  err: unknown;
  errTitle: string;
}) {
  if (ok)
    return (
      <Alert tone="success" title={okTitle}>
        {okBody}
      </Alert>
    );
  if (!err) return null;
  return (
    <Alert tone="danger" title={errTitle}>
      {err instanceof Error ? err.message : "Please retry."}
    </Alert>
  );
}

/** Lets admins upload the hospital logo and set the hospital display name inline. */
export function BrandingLogoCard({ defaultName }: { defaultName: string }) {
  const canBrand = useHasPermission(P.ADMIN.SETTINGS.BRANDING.MANAGE);
  const save = useSaveHospitalBrandingMutation();
  const [displayName, setDisplayName] = useState(defaultName);
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  /** Reads an uploaded raster logo (<=200 KB) into a data URL, clearing prior logo on rejection. */
  const handleFile = (file: File | null) => {
    setFileError(null);
    if (!file) return;
    if (file.size > MAX_LOGO_BYTES) {
      setLogoDataUrl(null);
      setFileError("Logo image must be 200 KB or smaller (PNG, JPEG, or WebP).");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setLogoDataUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  return (
    <Card padding="md" withBorder data-testid="his-branding-card">
      <Stack gap="sm">
        <Group gap="xs">
          <IconPhoto size={20} />
          <Title order={4}>Hospital logo & identity</Title>
        </Group>
        <Input
          label="Hospital display name"
          placeholder="City Multi-Specialty Hospital"
          value={displayName}
          onChange={(e) => setDisplayName(e.currentTarget.value)}
        />
        <Group gap="sm" align="center">
          <FileButton onChange={handleFile} accept="image/png,image/jpeg,image/webp">
            {(p) => (
              <Button
                {...p}
                tone="tertiary"
                leftSection={<IconUpload size={16} />}
                disabled={!canBrand}
              >
                Upload hospital logo
              </Button>
            )}
          </FileButton>
          {logoDataUrl && <Image src={logoDataUrl} alt="Hospital logo preview" h={36} w="auto" />}
        </Group>
        {fileError && (
          <Alert tone="warning" title="Logo file rejected">
            {fileError}
          </Alert>
        )}
        <SetupFeedback
          ok={save.isSuccess}
          okTitle="Branding saved"
          okBody="Hospital name and logo are now active."
          err={save.isError ? save.error : null}
          errTitle="Branding save failed"
        />
        <Group justify="flex-end">
          <Button
            tone="primary"
            loading={save.isPending}
            disabled={!canBrand || (!displayName.trim() && !logoDataUrl)}
            onClick={() => save.mutate({ displayName, logoDataUrl })}
          >
            Save branding & logo
          </Button>
        </Group>
      </Stack>
    </Card>
  );
}

/** Shows live HIS setup completeness and seeds clinical departments & masters in one click. */
export function ClinicalSeedCard({ bricks }: { bricks: string[] }) {
  const navigate = useNavigate();
  const canManage = useHasPermission(P.ADMIN.SETTINGS.GENERAL.MANAGE);
  const canCreateDepts = useHasPermission(P.ADMIN.SETTINGS.DEPARTMENTS.CREATE);
  const canManageModules = useHasPermission(P.ADMIN.SETTINGS.MODULES.MANAGE);
  const { data: status } = useHisCompletenessQuery(canManage);
  const seed = useSeedClinicalSetupMutation();
  const seedList = bricks.filter((b) => SEEDABLE.has(b));
  const canSeed = canCreateDepts && (seedList.length === 0 || canManageModules);

  return (
    <Card padding="md" withBorder data-testid="his-clinical-seed-card">
      <Stack gap="sm">
        <Group gap="xs">
          <IconStethoscope size={20} />
          <Title order={4}>Clinical setup & payments</Title>
        </Group>
        <Text size="xs" c="dimmed">
          {seedList.length > 0
            ? `Seed departments and module masters for ${seedList.join(", ")}.`
            : "No clinical module bricks selected — seeds standard hospital departments only."}
        </Text>
        {status && (
          <Group gap="xs" wrap="wrap">
            <Badge tone="info">{status.departments} departments</Badge>
            <Badge tone="info">{status.services} services</Badge>
            <Badge tone="info">{status.locations} locations</Badge>
            <Badge tone="success">{status.users} users</Badge>
          </Group>
        )}
        <SetupFeedback
          ok={seed.isSuccess}
          okTitle="Clinical setup seeded"
          okBody={
            seed.data
              ? `Created ${seed.data.departmentsCreated} dept(s); seeded ${seed.data.seededModules.join(", ")}.`
              : ""
          }
          err={seed.isError ? seed.error : null}
          errTitle="Clinical seeding failed"
        />
        <Group justify="space-between" wrap="wrap" gap="xs">
          <Button
            tone="tertiary"
            leftSection={<IconCreditCard size={16} />}
            onClick={() => void navigate("/admin/settings")}
          >
            Payment gateways & UPI
          </Button>
          <Button
            tone="primary"
            loading={seed.isPending}
            disabled={!canSeed}
            onClick={() => seed.mutate(seedList)}
          >
            Seed clinical setup
          </Button>
        </Group>
      </Stack>
    </Card>
  );
}
