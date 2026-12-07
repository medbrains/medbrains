import { Group, getDefaultZIndex, Stack, Text } from "@mantine/core";
import { authApi } from "@medbrains/api/modules/auth";
import { ApiError, setStepUpHandler } from "@medbrains/api/runtime";
import { useRef, useState } from "react";
import { useEffectOnce } from "react-use";
import { Button, Input, Modal } from "@/components/ui";

/**
 * App-wide step-up re-auth prompt. When any API call gets a `step_up_required`
 * 403, the client invokes the registered handler → this modal opens; on a
 * correct password (POST /auth/step-up sets the 5-min cookie) it resolves true
 * and the original request retries. Mounted once in the app shell.
 */
export function StepUpGate() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  /** Why the last try was refused, as the server worded it (wrong, or locked). */
  const [problem, setProblem] = useState<string | null>(null);
  const resolverRef = useRef<((ok: boolean) => void) | null>(null);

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
      // The server says which: a wrong password, or the account locked after
      // too many ("Too many wrong passwords. Try again in 15 minutes.").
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
      // It interrupts whatever asked for it, often from inside another dialog,
      // so it always sits on top.
      zIndex={getDefaultZIndex("max")}
    >
      <Stack gap="sm">
        <Text size="sm">This is a sensitive action — re-enter your password to continue.</Text>
        <Input
          type="password"
          label="Password"
          // A keyboard user lands on the field, not on the close button.
          data-autofocus
          value={password}
          error={problem}
          onChange={(e) => {
            setPassword(e.currentTarget.value);
            setProblem(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && password) {
              void submit();
            }
          }}
        />
        <Group justify="flex-end" gap="sm">
          <Button tone="secondary" onClick={() => finish(false)}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} loading={submitting} disabled={!password}>
            Confirm
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
