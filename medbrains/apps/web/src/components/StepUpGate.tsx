import { Group, getDefaultZIndex, Stack, Text } from "@mantine/core";
import { authApi } from "@medbrains/api/modules/auth";
import { ApiError, setStepUpHandler } from "@medbrains/api/runtime";
import { useRef, useState } from "react";
import { useEffectOnce } from "react-use";
import { Button, Input, Modal } from "@/components/ui";
import { PasskeyStepUpAction, useHasEnrolledPasskey } from "./StepUpPasskey";

/**
 * App-wide step-up re-auth prompt. When any API call gets a `step_up_required`
 * 403, the client invokes the registered handler → this modal opens; if the
 * clinician has an enrolled passkey they confirm with Touch ID / Face ID,
 * otherwise they re-enter their password. Mounted once in the app shell.
 */
export function StepUpGate() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const resolverRef = useRef<((ok: boolean) => void) | null>(null);
  const hasPasskey = useHasEnrolledPasskey(open);

  useEffectOnce(() => {
    setStepUpHandler(
      () =>
        new Promise<boolean>((resolve) => {
          resolverRef.current = resolve;
          setOpen(true);
        }),
    );
    return () => setStepUpHandler(null);
  });

  const finish = (ok: boolean) => {
    resolverRef.current?.(ok);
    resolverRef.current = null;
    setOpen(false);
    setPassword("");
    setProblem(null);
  };

  const submit = async () => {
    setSubmitting(true);
    try {
      await authApi.stepUp(password);
      finish(true);
    } catch (error) {
      const detail = error instanceof ApiError ? error.body.detail : undefined;
      setProblem(typeof detail === "string" ? detail : "Could not check the password. Try again.");
      setPassword("");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      opened={open}
      onClose={() => finish(false)}
      title="Confirm it's you"
      zIndex={getDefaultZIndex("max")}
    >
      <Stack gap="sm">
        <Text size="sm">
          {hasPasskey
            ? "Confirm with your passkey (Touch ID / Face ID) or enter your password to continue."
            : "This is a sensitive action — re-enter your password to continue."}
        </Text>
        <PasskeyStepUpAction
          hasPasskey={hasPasskey}
          disabled={submitting}
          onSuccess={() => finish(true)}
          onError={setProblem}
        />
        <Input
          type="password"
          label="Password"
          data-autofocus={!hasPasskey || undefined}
          value={password}
          error={problem}
          onChange={(e) => {
            setPassword(e.currentTarget.value);
            setProblem(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && password) void submit();
          }}
        />
        <Group justify="flex-end" gap="sm">
          <Button tone="secondary" onClick={() => finish(false)}>
            Cancel
          </Button>
          <Button
            tone={hasPasskey ? "secondary" : "primary"}
            onClick={() => void submit()}
            loading={submitting}
            disabled={!password}
          >
            Confirm
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
