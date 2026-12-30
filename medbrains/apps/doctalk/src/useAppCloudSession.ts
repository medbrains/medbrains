/**
 * Cloud session verification, debounced snapshot auto-sync, manual sync, and sign-out hook.
 */
import { notifications } from "@mantine/notifications";
import { useEffect, useState } from "react";
import { buildCurrentSnapshot } from "./appViews";
import { signOutFromServer, verifyAuthSession } from "./services/auth.service";
import { clearSyncCaches, pullClinicSnapshot, pushClinicSnapshot } from "./services/sync.service";
import { useClinicStore } from "./store/clinicStore";

export type CloudSessionState = "checking" | "verified" | "expired" | "offline";

export interface UseAppCloudSessionParams {
  liveConnectedServer: string;
  server: string;
  onRequireSignIn: () => void;
  onSignedOut: () => void;
}

/** Manages server session verification, debounced cloud sync, manual sync, and sign-out. */
export function useAppCloudSession({
  liveConnectedServer,
  server,
  onRequireSignIn,
  onSignedOut,
}: UseAppCloudSessionParams) {
  const signOutClinic = useClinicStore((s) => s.signOutClinic);
  const [syncing, setSyncing] = useState(false);
  const [sessionState, setSessionState] = useState<CloudSessionState>(() =>
    liveConnectedServer ? "checking" : "offline",
  );
  const [signedInUser, setSignedInUser] = useState<string>("");

  useEffect(() => {
    if (!liveConnectedServer) {
      setSessionState("offline");
      setSignedInUser("");
      return;
    }
    let cancelled = false;
    setSessionState("checking");
    void verifyAuthSession(liveConnectedServer).then((res) => {
      if (cancelled) return;
      if (res.authenticated) {
        setSessionState("verified");
        setSignedInUser(res.username ?? "");
      } else {
        setSessionState("expired");
        setSignedInUser("");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [liveConnectedServer]);

  useEffect(() => {
    if (!liveConnectedServer || sessionState !== "verified") return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = useClinicStore.subscribe(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        pushClinicSnapshot(liveConnectedServer, buildCurrentSnapshot()).catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : "";
          if (msg.toLowerCase().includes("expired") || msg.includes("401")) {
            setSessionState("expired");
          }
        });
      }, 2000);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsub();
    };
  }, [liveConnectedServer, sessionState]);

  /** Manually syncs the clinic workspace with tenant-isolated PostgreSQL on api.docta.lk. */
  async function handleManualSync() {
    if (!liveConnectedServer || sessionState === "expired") {
      onRequireSignIn();
      return;
    }
    setSyncing(true);
    try {
      await pushClinicSnapshot(liveConnectedServer, buildCurrentSnapshot());
      const pulled = await pullClinicSnapshot(liveConnectedServer);
      if (pulled) useClinicStore.getState().restoreBackup(JSON.stringify(pulled));
      setSessionState("verified");
      notifications.show({
        title: "Cloud Sync Complete",
        message: "Your clinic workspace is up to date across devices.",
        color: "green",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Sync failed";
      if (msg.toLowerCase().includes("expired") || msg.includes("401")) {
        setSessionState("expired");
        onRequireSignIn();
      }
      notifications.show({ title: "Cloud Sync Reconnect Needed", message: msg, color: "orange" });
    } finally {
      setSyncing(false);
    }
  }

  /** Signs out on the server, wipes local PHI from browser state, and clears session tokens. */
  async function handleSignOut() {
    const liveServer = liveConnectedServer || server || "https://api.docta.lk";
    await signOutFromServer(liveServer);
    clearSyncCaches();
    signOutClinic();
    setSessionState("offline");
    setSignedInUser("");
    onSignedOut();
    notifications.show({
      title: "Signed out cleanly",
      message: "Cloud session closed and patient records cleared from this browser.",
      color: "blue",
    });
  }

  return {
    syncing,
    sessionState,
    setSessionState,
    signedInUser,
    isCloudVerified: Boolean(liveConnectedServer) && sessionState === "verified",
    handleManualSync,
    handleSignOut,
  };
}
