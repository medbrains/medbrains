import { Divider, Text } from "@mantine/core";
import { authApi } from "@medbrains/api/modules/auth";
import { IconFingerprint } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui";
import { isPasskeySupported, verifyPasskeyStepUp } from "@/lib/passkey-webauthn";

/** Checks whether the signed-in clinician has at least one active passkey enrolled. */
export function useHasEnrolledPasskey(enabled: boolean): boolean {
  const supported = isPasskeySupported() && typeof authApi.listPasskeys === "function";
  const { data } = useQuery({
    queryKey: ["my-passkeys"],
    queryFn: () => authApi.listPasskeys(),
    enabled: enabled && supported,
    staleTime: 30_000,
    retry: false,
  });
  return Boolean(data && data.length > 0);
}

/** Primary passkey verification button shown only when the user has an enrolled passkey. */
export function PasskeyStepUpAction({
  hasPasskey,
  disabled,
  onSuccess,
  onError,
}: {
  hasPasskey: boolean;
  disabled: boolean;
  onSuccess: () => void;
  onError: (msg: string) => void;
}) {
  const [pending, setPending] = useState(false);
  if (!hasPasskey) {
    return isPasskeySupported() ? (
      <Text size="xs" c="dimmed">
        Tip: Add a passkey in My Profile to sign with Touch ID / Face ID next time.
      </Text>
    ) : null;
  }

  /** Triggers browser WebAuthn biometric verification to mint a fresh step-up proof. */
  const verify = async () => {
    setPending(true);
    try {
      await verifyPasskeyStepUp();
      onSuccess();
    } catch (error) {
      onError(error instanceof Error ? error.message : "Passkey verification failed.");
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <Button
        tone="primary"
        leftSection={<IconFingerprint size={16} />}
        loading={pending}
        disabled={disabled}
        onClick={() => void verify()}
      >
        Confirm with Passkey / Touch ID
      </Button>
      <Divider label="or use password instead" labelPosition="center" />
    </>
  );
}
