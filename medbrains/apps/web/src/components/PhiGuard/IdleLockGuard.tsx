import { Group, getDefaultZIndex, Stack, Text } from "@mantine/core";
import { authApi } from "@medbrains/api/modules/auth";
import { ApiError } from "@medbrains/api/runtime";
import * as stores from "@medbrains/stores";
import { IconLock, IconLogout } from "@tabler/icons-react";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAiAssistantStore as ai } from "@/components/ai/assistant-store";
import { PasskeyStepUpAction, useHasEnrolledPasskey } from "@/components/StepUpPasskey";
import { Button, Input, Modal } from "@/components/ui";
import { sessionService } from "@/services/session.service";

const PASSIVE_EVENTS = ["pointerdown", "touchstart", "wheel"] as const;
stores.registerSessionReset(() => ai.setState(ai.getInitialState()));
/** Wipes client PHI stores & cache; calls server logout when initiated locally. */
function wipeWorkstation(qc: QueryClient, broadcast: boolean) {
  if (broadcast) void sessionService.logout().catch(() => undefined);
  stores.endClientSession(qc, broadcast);
}
/** Tracks idle lock, `Alt+L` shortcut, cross-tab sync, and 30m automatic hard wipe. */
function useWorkstationLock(idle: number, hard: number, onLock?: (v: boolean) => void) {
  const qc = useQueryClient();
  const [locked, setLocked] = useState(false);
  const cb = useRef(onLock);
  cb.current = onLock;
  const setLock = useCallback((v: boolean) => {
    setLocked(v);
    cb.current?.(v);
  }, []);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    /** Rearms the inactivity lock countdown. */
    const arm = () => {
      clearTimeout(t);
      t = setTimeout(() => setLock(true), idle);
    };
    const ch =
      typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(stores.SESSION_CHANNEL);
    if (ch)
      ch.onmessage = ({ data }: MessageEvent<{ type?: string } | null>) =>
        data?.type === "logout"
          ? wipeWorkstation(qc, false)
          : data?.type === "lock"
            ? setLock(true)
            : data?.type === "activity" && !locked && arm();
    let last = 0;
    /** Resets idle countdown on throttled input or locks immediately on `Alt+L`. */
    const onAct = (ev: Event) => {
      const k = ev instanceof KeyboardEvent ? ev : null;
      if (k?.altKey && !k.ctrlKey && !k.metaKey && k.key.toLowerCase() === "l") {
        k.preventDefault();
        setLock(true);
        return ch?.postMessage({ type: "lock" });
      }
      if (Date.now() - last < 1_000) return;
      last = Date.now();
      arm();
      ch?.postMessage({ type: "activity" });
    };
    if (locked) t = setTimeout(() => wipeWorkstation(qc, true), hard > idle ? hard - idle : hard);
    else {
      arm();
      window.addEventListener("keydown", onAct);
      for (const e of PASSIVE_EVENTS) window.addEventListener(e, onAct, { passive: true });
    }
    return () => {
      ch?.close();
      clearTimeout(t);
      window.removeEventListener("keydown", onAct);
      for (const e of PASSIVE_EVENTS) window.removeEventListener(e, onAct);
    };
  }, [idle, hard, locked, qc, setLock]);
  return { locked, unlock: () => setLock(false), wipe: () => wipeWorkstation(qc, true) };
}
/** Ward-PC privacy shield: hides PHI on idle/`Alt+L`, keeps unsaved forms, wipes at 30m. */
export function IdleLockGuard({
  idleTimeoutMs: idle = 600_000,
  hardWipeTimeoutMs: hard = 1_800_000,
  onLockChange,
}: {
  idleTimeoutMs?: number;
  hardWipeTimeoutMs?: number;
  onLockChange?: (v: boolean) => void;
}) {
  const user = stores.useAuthStore((s) => s.user);
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { locked, unlock, wipe } = useWorkstationLock(idle, hard, onLockChange);
  const pk = useHasEnrolledPasskey(locked);
  /** Re-authenticates with password to unlock without destroying unsaved drafts. */
  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      await authApi.stepUp(pw);
      unlock();
    } catch (e) {
      setErr(
        e instanceof ApiError && typeof e.body.detail === "string"
          ? e.body.detail
          : "Incorrect password. Try again.",
      );
    } finally {
      setPw("");
      setBusy(false);
    }
  };
  if (!user) return null;
  return (
    <Modal
      opened={locked}
      onClose={() => {}}
      title="Workstation locked"
      fullScreen
      withCloseButton={false}
      closeOnClickOutside={false}
      closeOnEscape={false}
      zIndex={getDefaultZIndex("max")}
    >
      <Stack gap="md" maw={420} mx="auto" mt="xl">
        <Group gap="xs">
          <IconLock size={20} aria-hidden="true" />
          <Text size="sm">{user.full_name || user.username} — Locked; drafts preserved.</Text>
        </Group>
        <PasskeyStepUpAction hasPasskey={pk} disabled={busy} onSuccess={unlock} onError={setErr} />
        <Input
          type="password"
          label="Password"
          value={pw}
          error={err}
          onChange={(e) => setPw(e.currentTarget.value)}
          onKeyDown={(e) => e.key === "Enter" && pw && void submit()}
        />
        <Group justify="space-between" gap="sm">
          <Button tone="danger" leftSection={<IconLogout size={16} />} onClick={wipe}>
            Sign out &amp; wipe screen
          </Button>
          <Button tone="primary" onClick={() => void submit()} loading={busy} disabled={!pw}>
            Unlock
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
