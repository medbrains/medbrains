/**
 * Clinic / Hospital 60-Second Registration and Sign-In modal powered by React Hook Form + Zod 4
 * with official Cloudflare Turnstile protection and zero technical server clutter.
 */
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Button,
  Group,
  Modal,
  PasswordInput,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconBuildingHospital, IconCloudCheck, IconLogin } from "@tabler/icons-react";
import { useCallback, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { signInToServer } from "../services/auth.service";
import { pullClinicSnapshot } from "../services/sync.service";
import { useClinicStore } from "../store/clinicStore";
import { ClinicSignupForm } from "./ClinicSignupForm";
import { TurnstileBox } from "./TurnstileBox";

const loginSchema = z.object({
  hospitalCode: z.string().optional(),
  username: z.string().min(2, "Enter username or email"),
  password: z.string().min(4, "Enter password"),
});

type LoginValues = z.infer<typeof loginSchema>;

export interface AuthModalProps {
  opened: boolean;
  initialTab: "signup" | "login";
  onClose: () => void;
  onAuthenticated?: () => void;
}

/** Modal allowing hospitals and clinics to register a new tenant or sign in cleanly. */
export function AuthModal({ opened, initialTab, onClose, onAuthenticated }: AuthModalProps) {
  const clinic = useClinicStore((s) => s.clinic);
  const updateClinic = useClinicStore((s) => s.updateClinic);
  const clearClinicalRecords = useClinicStore((s) => s.clearClinicalRecords);
  const clearDemoData = useClinicStore((s) => s.clearDemoData);
  const [tab, setTab] = useState<"signup" | "login">(initialTab);
  const [statusMsg, setStatusMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileRequired, setTurnstileRequired] = useState(false);
  const [turnstileNonce, setTurnstileNonce] = useState(0);

  const serverUrl = clinic.liveConnectedServer || clinic.server || "https://api.docta.lk";
  const handleToken = useCallback((tok: string) => setTurnstileToken(tok), []);
  const handleRequired = useCallback((req: boolean) => setTurnstileRequired(req), []);

  const loginForm = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      hospitalCode: clinic.code === "CITYCARE" ? "" : clinic.code || "",
      username: "",
      password: "",
    },
  });

  /** Authenticates the clinic user against DocTalk Cloud with Turnstile verification. */
  async function handleLogin(values: LoginValues) {
    if (turnstileRequired && !turnstileToken) {
      setStatusMsg("Please complete the quick security check below before signing in.");
      return;
    }
    setBusy(true);
    setStatusMsg("");
    const rawUser = values.username.trim();
    const normalizedUser = rawUser.includes("@")
      ? (rawUser.split("@")[0] ?? rawUser).toLowerCase().replace(/[^a-z0-9_.-]/g, "")
      : rawUser;
    const nextCode = values.hospitalCode?.trim().toUpperCase() || "";
    const switchingClinic =
      (nextCode && nextCode !== clinic.code.toUpperCase()) || clinic.code === "CITYCARE";
    try {
      await signInToServer(
        serverUrl,
        normalizedUser || rawUser,
        values.password,
        nextCode || undefined,
        turnstileToken,
      );
      const clean = serverUrl.trim().replace(/\/+$/, "");
      if (switchingClinic) {
        clearClinicalRecords();
      } else {
        clearDemoData();
      }
      updateClinic({
        server: clean,
        liveConnectedServer: clean,
        ...(nextCode ? { code: nextCode } : {}),
      });
      try {
        const snapshot = await pullClinicSnapshot(clean);
        if (snapshot) {
          useClinicStore.getState().restoreBackup(JSON.stringify(snapshot));
          updateClinic({ server: clean, liveConnectedServer: clean });
        }
      } catch {
        // Fresh tenant without a saved snapshot yet — keep clean clinic workspace.
      }
      notifications.show({
        title: "Signed In to DocTalk Cloud",
        message: "Cloud sync, Google Meet & MedBrains AWS Voice are active.",
        color: "green",
        icon: <IconCloudCheck size={16} />,
      });
      setBusy(false);
      onClose();
      onAuthenticated?.();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network error";
      setTurnstileNonce((n) => n + 1);
      setStatusMsg(
        msg.includes("401")
          ? "Incorrect email/username or password. Please check and try again."
          : msg.includes("403")
            ? "Security check refreshed — please wait for the green checkmark and click Sign In again."
            : `Could not sign in (${msg}).`,
      );
      setBusy(false);
    }
  }

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      size="lg"
      title={
        <Group gap="xs">
          <IconBuildingHospital size={18} />
          <Text fw={700}>
            {tab === "signup" ? "Register Clinic / Hospital (60s Setup)" : "Sign In to Your Clinic"}
          </Text>
        </Group>
      }
    >
      <Stack gap="md">
        <SegmentedControl
          fullWidth
          value={tab}
          onChange={(v) => {
            setTab(v === "login" ? "login" : "signup");
            setStatusMsg("");
          }}
          data={[
            { label: "Register New Clinic / Hospital", value: "signup" },
            { label: "Sign In (Existing Clinic)", value: "login" },
          ]}
        />

        {statusMsg && (
          <Alert color="blue" variant="light">
            {statusMsg}
          </Alert>
        )}

        {tab === "signup" ? (
          <ClinicSignupForm
            showServerField={false}
            submitLabel="Create Clinic & Open Dashboard"
            onCancel={onClose}
            onComplete={() => {
              onClose();
              onAuthenticated?.();
            }}
          />
        ) : (
          <form onSubmit={loginForm.handleSubmit(handleLogin)}>
            <Stack gap="sm">
              <TextInput
                label="Email or Username"
                placeholder="doctor@clinic.in"
                withAsterisk
                {...loginForm.register("username")}
                error={loginForm.formState.errors.username?.message}
              />
              <PasswordInput
                label="Password"
                withAsterisk
                {...loginForm.register("password")}
                error={loginForm.formState.errors.password?.message}
              />
              <TextInput
                label="Clinic Code (optional)"
                placeholder="e.g. IDHAYADENTAL"
                {...loginForm.register("hospitalCode")}
              />
              <TurnstileBox
                serverBase={serverUrl}
                action="his_login"
                resetNonce={turnstileNonce}
                onToken={handleToken}
                onRequiredChange={handleRequired}
              />
              <Group justify="space-between" mt="xs">
                {clinic.liveConnectedServer ? (
                  <Button
                    variant="subtle"
                    color="gray"
                    onClick={() => {
                      updateClinic({ liveConnectedServer: "" });
                      onClose();
                    }}
                  >
                    Use Offline Mode
                  </Button>
                ) : (
                  <Text size="xs" c="dimmed">
                    Encrypted multi-device clinic sync
                  </Text>
                )}
                <Button type="submit" loading={busy} leftSection={<IconLogin size={16} />}>
                  Sign In &amp; Open Dashboard
                </Button>
              </Group>
            </Stack>
          </form>
        )}
      </Stack>
    </Modal>
  );
}
