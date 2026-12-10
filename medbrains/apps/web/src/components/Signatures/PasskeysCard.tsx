import { Group, Stack, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { authApi } from "@medbrains/api/modules/auth";
import { IconCheck, IconFingerprint, IconTrash } from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Badge, Button, Card, Input } from "@/components/ui";
import { enrollPasskey, isPasskeySupported } from "@/lib/passkey-webauthn";

const PASSKEYS_KEY = ["my-passkeys"] as const;

/**
 * Self-service passkey management card (mounted on My Profile and Doctor Profile).
 * Lets clinicians enroll Touch ID / Face ID / security keys for signing step-up.
 */
export function PasskeysCard() {
  const queryClient = useQueryClient();
  const supported = isPasskeySupported();
  const [label, setLabel] = useState("");

  const passkeysQuery = useQuery({
    queryKey: PASSKEYS_KEY,
    queryFn: () => authApi.listPasskeys(),
    enabled: supported,
  });
  const passkeys = Array.isArray(passkeysQuery.data) ? passkeysQuery.data : [];

  const addPasskey = useMutation({
    mutationFn: () => enrollPasskey(label),
    onSuccess: () => {
      setLabel("");
      void queryClient.invalidateQueries({ queryKey: PASSKEYS_KEY });
      notifications.show({
        title: "Passkey added",
        message: "You can now confirm clinical signatures with Touch ID / Face ID or this key.",
        color: "success",
        icon: <IconCheck size={16} />,
      });
    },
    onError: (err: Error) => {
      notifications.show({ title: "Passkey not added", message: err.message, color: "danger" });
    },
  });

  const removePasskey = useMutation({
    mutationFn: (id: string) => authApi.deletePasskey(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: PASSKEYS_KEY });
      notifications.show({ title: "Passkey removed", message: "Revoked.", color: "success" });
    },
    onError: (err: Error) => {
      notifications.show({ title: "Could not remove", message: err.message, color: "danger" });
    },
  });

  return (
    <Card padding="lg" withBorder>
      <Stack gap="sm">
        <Group justify="space-between">
          <Group gap="xs">
            <IconFingerprint size={18} />
            <Text fw={600} size="sm">
              Passkeys for signing
            </Text>
          </Group>
          <Badge size="xs" tone={passkeys.length > 0 ? "success" : "neutral"}>
            {passkeys.length} active
          </Badge>
        </Group>
        <Text size="xs" c="dimmed">
          Use Touch ID, Face ID, Windows Hello, or a hardware security key to verify clinical
          signatures instead of typing your password every time.
        </Text>
        {!supported && (
          <Text size="xs" c="dimmed">
            This browser does not support WebAuthn passkeys.
          </Text>
        )}
        {supported && (
          <>
            <Group gap="xs" align="flex-end">
              <Input
                style={{ flex: 1 }}
                label="Device name"
                placeholder="e.g. Clinic MacBook Touch ID"
                value={label}
                onChange={(e) => setLabel(e.currentTarget.value)}
              />
              <Button
                size="sm"
                tone="primary"
                leftSection={<IconFingerprint size={15} />}
                loading={addPasskey.isPending}
                onClick={() => addPasskey.mutate()}
              >
                Add passkey
              </Button>
            </Group>
            {passkeys.map((pk) => (
              <Group key={pk.id} justify="space-between" wrap="nowrap">
                <Stack gap={0}>
                  <Text size="sm" fw={500}>
                    {pk.label}
                  </Text>
                  <Text size="xs" c="dimmed">
                    Added {new Date(pk.created_at).toLocaleDateString()}
                    {pk.last_used_at
                      ? ` · Last used ${new Date(pk.last_used_at).toLocaleDateString()}`
                      : ""}
                  </Text>
                </Stack>
                <Button
                  size="xs"
                  tone="ghost"
                  leftSection={<IconTrash size={13} />}
                  loading={removePasskey.isPending}
                  onClick={() => removePasskey.mutate(pk.id)}
                >
                  Remove
                </Button>
              </Group>
            ))}
          </>
        )}
      </Stack>
    </Card>
  );
}
