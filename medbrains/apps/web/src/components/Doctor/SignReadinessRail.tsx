import { Group, SimpleGrid, Stack, Text } from "@mantine/core";
import { authApi } from "@medbrains/api/modules/auth";
import { useHasPermission } from "@medbrains/stores";
import { P } from "@medbrains/types";
import { IconCheck, IconFingerprint, IconShieldCheck, IconSignature } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { Badge, type BadgeTone, Button, Card } from "@/components/ui";
import { isPasskeySupported } from "@/lib/passkey-webauthn";

type SigStatus = "checking" | "ready" | "missing" | "error" | "idle" | "unknown";

const SIG_BADGE: Record<SigStatus, { tone: BadgeTone; label: string }> = {
  ready: { tone: "success", label: "Ready" },
  missing: { tone: "warning", label: "Set up" },
  error: { tone: "danger", label: "Retry" },
  unknown: { tone: "warning", label: "Retry" },
  checking: { tone: "neutral", label: "Checking" },
  idle: { tone: "neutral", label: "Checking" },
};

interface SignReadinessRailProps {
  /** Whether the server accepted this clinician's doctor profile for signing. */
  doctorReady: boolean;
  /** Whether the server rejected signing specifically because no doctor profile exists. */
  needsDoctorProfile: boolean;
  /** Signature check status from `useOwnSignature`. */
  signatureStatus: SigStatus;
  /** Opens the inline Signature Pad setup dialog right inside SignWorkspace. */
  onOpenSignatureSetup: () => void;
  /** Whether the review snapshot loaded and is ready for final attestation. */
  reviewReady: boolean;
}

/** Step 1 badge tone and label from doctor profile state. */
function doctorBadge(
  doctorReady: boolean,
  needsProfile: boolean,
): { tone: BadgeTone; label: string } {
  if (doctorReady) return { tone: "success", label: "Verified" };
  if (needsProfile) return { tone: "warning", label: "Needed" };
  return { tone: "neutral", label: "Checking" };
}

/** Step 2 card showing signature status and direct Signature Pad trigger. */
function SignatureStepCard({
  status,
  canManage,
  onOpen,
}: {
  status: SigStatus;
  canManage: boolean;
  onOpen: () => void;
}) {
  const badge = SIG_BADGE[status];
  const ready = status === "ready";
  return (
    <Card withBorder padding="xs">
      <Stack gap={4}>
        <Group justify="space-between" wrap="nowrap">
          <Text size="xs" c="dimmed" fw={600}>
            2. Signature pad
          </Text>
          <Badge size="xs" tone={badge.tone}>
            {badge.label}
          </Badge>
        </Group>
        {canManage ? (
          <Button
            size="xs"
            tone={ready ? "ghost" : "secondary"}
            leftSection={<IconSignature size={16} />}
            onClick={onOpen}
          >
            {ready ? "Replace signature" : "Set up signature"}
          </Button>
        ) : (
          <Text size="xs" c="dimmed">
            {ready ? "Active signature on file" : "No signature set"}
          </Text>
        )}
      </Stack>
    </Card>
  );
}

/** 3-step horizontal readiness rail matching the MedBrains Stitch signoff flow. */
export function SignReadinessRail({
  doctorReady,
  needsDoctorProfile,
  signatureStatus,
  onOpenSignatureSetup,
  reviewReady,
}: SignReadinessRailProps) {
  const canManageSig = useHasPermission(P.SIGNATURES.OWN.MANAGE);
  const docBadge = doctorBadge(doctorReady, needsDoctorProfile);
  const passkeysQuery = useQuery({
    queryKey: ["my-passkeys"],
    queryFn: () => authApi.listPasskeys(),
    enabled: isPasskeySupported() && typeof authApi.listPasskeys === "function",
    staleTime: 30_000,
    retry: false,
  });
  const hasPasskey = Array.isArray(passkeysQuery.data) && passkeysQuery.data.length > 0;

  return (
    <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="xs">
      <Card withBorder padding="xs">
        <Stack gap={4}>
          <Group justify="space-between" wrap="nowrap">
            <Text size="xs" c="dimmed" fw={600}>
              1. Doctor registration
            </Text>
            <Badge size="xs" tone={docBadge.tone}>
              {docBadge.label}
            </Badge>
          </Group>
          <Text size="xs" c="dimmed">
            MCI / State council number
          </Text>
        </Stack>
      </Card>

      <SignatureStepCard
        status={signatureStatus}
        canManage={canManageSig}
        onOpen={onOpenSignatureSetup}
      />

      <Card withBorder padding="xs">
        <Stack gap={4}>
          <Group justify="space-between" wrap="nowrap">
            <Text size="xs" c="dimmed" fw={600}>
              3. Review &amp; sign
            </Text>
            <Badge size="xs" tone={reviewReady ? "primary" : "neutral"}>
              {reviewReady ? "Ready" : "Waiting"}
            </Badge>
          </Group>
          <Group gap={4}>
            {hasPasskey ? (
              <IconFingerprint size={16} />
            ) : reviewReady ? (
              <IconCheck size={16} />
            ) : (
              <IconShieldCheck size={16} />
            )}
            <Text size="xs" c="dimmed">
              {hasPasskey ? "Ed25519 + Passkey ready" : "Ed25519 + Password step-up"}
            </Text>
          </Group>
        </Stack>
      </Card>
    </SimpleGrid>
  );
}
