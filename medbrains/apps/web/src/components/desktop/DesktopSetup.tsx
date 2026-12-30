import { Box, Divider, PasswordInput, Stack, Text, TextInput } from "@mantine/core";
import { IconCloudDownload, IconDeviceDesktop, IconQrcode, IconServer } from "@tabler/icons-react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Brand } from "@/components/Brand";
import { Alert, Button, Card, TextArea } from "@/components/ui";
import { desktopInvoke } from "@/lib/desktop-runtime";
import classes from "./desktop-setup.module.scss";
import { LiveSyncProgressCard } from "./LiveSyncProgressCard";

/**
 * What a scanned QR says (`BindingInfo` in apps/desktop). The desktop checks
 * the address; the name is unsigned text, shown only as a hint.
 */
interface BindingInfo {
  hospital: string;
  address: string;
}

/** Status reported by `desktop_standalone_status` for local offline clinic mode. */
interface StandaloneStatus {
  enabled: boolean;
  origin: string | null;
  server_binary_found: boolean;
  data_dir: string;
}

/** Hand the address to the desktop, which checks it and opens it. */
const connect = (address: string) => desktopInvoke<void>("desktop_server_connect", { address });

/** Ask the desktop what a hospital QR says, before connecting to it. */
const readCode = (code: string) => desktopInvoke<BindingInfo>("desktop_server_read_code", { code });

/** Read whether the standalone offline clinic server binary is bundled on this PC. */
const readStandaloneStatus = () => desktopInvoke<StandaloneStatus>("desktop_standalone_status");

/** Morning live-DB copy status reported by `desktop_morning_sync_status`. */
interface MorningSyncStatus {
  live_sync_url: string | null;
  morning_sync_due: boolean;
  last_sync_day: number | null;
}

/** Boot the local 127.0.0.1 offline clinic server and navigate into it. */
const startStandalone = () => desktopInvoke<void>("desktop_standalone_start");

/** Read whether a daily morning live-DB copy is due for offline standalone mode. */
const readMorningSyncStatus = () => desktopInvoke<MorningSyncStatus>("desktop_morning_sync_status");

/** Download a live clinic DB snapshot, restore into local Postgres 17, and launch offline mode. */
const seedFromLiveDb = (args: { liveUrl: string; username: string; password: string }) =>
  desktopInvoke<void>("desktop_seed_from_live_db", args);

/** First-time live DB copy & every-morning refresh controls for standalone offline mode. */
function LiveDbSeedControls({ disabled }: { disabled: boolean }) {
  const morning = useQuery({
    queryKey: ["desktop-morning-sync-status"],
    queryFn: readMorningSyncStatus,
    retry: false,
  });
  const [liveUrl, setLiveUrl] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const effectiveUrl = liveUrl || morning.data?.live_sync_url || "";
  const seed = useMutation({ mutationFn: seedFromLiveDb });

  return (
    <Stack gap="xs">
      {morning.data?.morning_sync_due && (
        <Alert tone="info" title="Morning live-DB sync due">
          Pull a fresh copy from {morning.data.live_sync_url} before starting today&apos;s clinic.
        </Alert>
      )}
      <TextInput
        label="Hospital server URL (first-time & morning live DB copy)"
        placeholder="https://rishihospital.medbrains.in"
        value={effectiveUrl}
        onChange={(e) => setLiveUrl(e.currentTarget.value)}
      />
      <TextInput
        label="Admin email or username"
        placeholder="admin@rishihospital.in"
        value={username}
        onChange={(e) => setUsername(e.currentTarget.value)}
      />
      <PasswordInput
        label="Admin password"
        placeholder="Enter hospital admin password"
        value={password}
        onChange={(e) => setPassword(e.currentTarget.value)}
      />
      <Button
        tone="secondary"
        leftSection={<IconCloudDownload size={16} />}
        loading={seed.isPending}
        disabled={disabled || !effectiveUrl.trim() || !username.trim() || !password}
        onClick={() =>
          seed.mutate({ liveUrl: effectiveUrl.trim(), username: username.trim(), password })
        }
      >
        {seed.isPending ? "Copying & Restoring Live DB…" : "Copy Live DB & Start Offline"}
      </Button>
      <LiveSyncProgressCard active={seed.isPending} />
      {seed.isError && (
        <Alert tone="danger" title="Could not copy live database">
          {seed.error.message}
        </Alert>
      )}
    </Stack>
  );
}

/** Standalone 100% offline clinic launcher section on the desktop setup screen. */
function StandaloneOfflineSection() {
  const standalone = useQuery({
    queryKey: ["desktop-standalone-status"],
    queryFn: readStandaloneStatus,
    retry: false,
  });
  const startOffline = useMutation({ mutationFn: startStandalone });
  const canStartOffline = standalone.data?.server_binary_found === true;

  return (
    <>
      <Divider label="Or run offline on this PC" labelPosition="center" />
      <Stack gap="xs">
        <Text size="sm" c="var(--mb-text-secondary)">
          Work 100% offline all day with zero internet needed. Use Server → Sync / Backup Now… each
          evening to save a backup or sync online.
        </Text>
        <Button
          tone="secondary"
          leftSection={<IconDeviceDesktop size={16} />}
          loading={startOffline.isPending}
          disabled={!canStartOffline}
          onClick={() => startOffline.mutate()}
        >
          Start Offline on This Computer
        </Button>
        {standalone.isSuccess && !canStartOffline && (
          <Text size="xs" c="var(--mb-text-secondary)">
            Install the MedBrains Standalone Clinic release for Windows or macOS to enable local
            offline mode.
          </Text>
        )}
        {startOffline.isError && (
          <Alert tone="danger" title="Could not start offline mode">
            {startOffline.error.message}
          </Alert>
        )}
        <LiveDbSeedControls disabled={!canStartOffline} />
      </Stack>
    </>
  );
}

/**
 * The desktop app's first-launch screen: which hospital server this computer
 * opens. Typed, or read from the hospital QR the appliance screen shows (the
 * same code the phone apps scan) with the desk's QR scanner or by pasting it.
 * The desktop checks the server answers before it leaves this screen.
 */
export function DesktopSetup() {
  const [address, setAddress] = useState("");
  const [code, setCode] = useState("");
  const open = useMutation({ mutationFn: connect });
  const read = useMutation({ mutationFn: readCode });

  return (
    <Box component="main" className={classes.page}>
      <Card className={classes.card}>
        <Stack gap="lg">
          <Stack align="center" gap="xs">
            <Brand surface="signin" />
            <Text component="h1" fw={600}>
              Connect to your hospital
            </Text>
            <Text size="sm" c="var(--mb-text-secondary)" ta="center">
              Enter your hospital's MedBrains server, or scan the hospital QR on its appliance
              screen. You can change it later from the Server menu.
            </Text>
          </Stack>

          <Stack
            component="form"
            gap="sm"
            onSubmit={(event) => {
              event.preventDefault();
              if (address.trim()) open.mutate(address);
            }}
          >
            <TextInput
              label="Server address"
              description="Ask your IT desk. It starts with https://"
              placeholder="https://hims.example.org"
              leftSection={<IconServer size={16} />}
              value={address}
              onChange={(event) => setAddress(event.currentTarget.value)}
              autoFocus
            />
            <Button
              type="submit"
              tone="primary"
              loading={open.isPending}
              disabled={!address.trim()}
            >
              Connect
            </Button>
          </Stack>

          <Stack gap="sm">
            <TextArea
              label="Or scan the hospital QR"
              description="Click here, then scan with the desk's QR scanner, or paste the code."
              autosize
              minRows={2}
              value={code}
              onChange={(event) => {
                setCode(event.currentTarget.value);
                read.reset();
              }}
            />
            <Button
              tone="secondary"
              leftSection={<IconQrcode size={16} />}
              loading={read.isPending}
              disabled={!code.trim()}
              onClick={() => read.mutate(code)}
            >
              Read the code
            </Button>
            {read.data && (
              <Alert tone="info" title={`Connect to ${read.data.address}`}>
                <Stack gap="xs" align="flex-start">
                  <Text size="sm">Name from the QR code (not verified): {read.data.hospital}</Text>
                  <Text size="sm">Check this address with your IT desk before you connect.</Text>
                  <Button
                    tone="primary"
                    size="xs"
                    loading={open.isPending}
                    onClick={() => read.data && open.mutate(read.data.address)}
                  >
                    Connect to {read.data.address}
                  </Button>
                </Stack>
              </Alert>
            )}
            {read.isError && (
              <Alert tone="danger" title="Not a hospital code">
                {read.error.message}
              </Alert>
            )}
          </Stack>

          {open.isError && (
            <Alert tone="danger" title="Could not connect">
              {open.error.message}
            </Alert>
          )}

          <StandaloneOfflineSection />
        </Stack>
      </Card>
    </Box>
  );
}
