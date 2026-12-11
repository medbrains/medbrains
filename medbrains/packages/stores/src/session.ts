import type { QueryClient } from "@tanstack/react-query";
import { useAuthStore } from "./auth-store.js";
import { useModuleStore } from "./module-store.js";
import { useOrderBasketStore } from "./order-basket-store.js";
import { usePermissionStore } from "./permission-store.js";

export const SESSION_CHANNEL = "medbrains-session";
type SessionEvent = { type: "logout" | "lock" | "activity" };
const resetHooks = new Set<() => void>();
/** Registers a store reset callback invoked on session teardown. */
export function registerSessionReset(fn: () => void): () => void {
  resetHooks.add(fn);
  return () => void resetHooks.delete(fn);
}
/** Posts a session event to sibling tabs on the same workstation. */
export function broadcastSessionEvent(ev: SessionEvent): void {
  if (typeof BroadcastChannel === "undefined") return;
  const ch = new BroadcastChannel(SESSION_CHANNEL);
  ch.postMessage(ev);
  ch.close();
}
/** Subscribes to cross-tab session events and returns a cleanup callback. */
export function subscribeSessionEvents(onEv: (e: SessionEvent) => void): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const ch = new BroadcastChannel(SESSION_CHANNEL);
  ch.onmessage = ({ data }: MessageEvent<SessionEvent | null>) => data?.type && onEv(data);
  return () => ch.close();
}

/**
 * Sign the user out of every store at once: auth, switched-off apps and permissions. The next
 * person on this workstation may belong to another hospital, so they must never see this
 * session's apps or rights while their own load.
 */
export function clearSession(): void {
  useAuthStore.getState().clearAuth();
  useAuthStore.persist.clearStorage();
  if (typeof window !== "undefined") window.localStorage.removeItem("auth-storage");
  useModuleStore.getState().clearModules();
  usePermissionStore.getState().clearPermissions();
  useOrderBasketStore.setState(useOrderBasketStore.getInitialState());
  useOrderBasketStore.persist.clearStorage();
  for (const reset of resetHooks) reset();
}

/**
 * End the session on this device: stop every query in flight, sign out of every store (which
 * unmounts the signed-in screens, their polls and the notifications socket), then drop the cache,
 * which holds this session's patient data. Used on sign-out and when the server refuses a refresh.
 */
export function endClientSession(queryClient: QueryClient, broadcast = true): void {
  void queryClient.cancelQueries();
  clearSession();
  queryClient.clear();
  if (broadcast) broadcastSessionEvent({ type: "logout" });
}
