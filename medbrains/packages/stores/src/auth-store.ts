import type { User } from "@medbrains/types";
import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import { createSessionStorageAdapter } from "./platform-storage.js";

/** Stores new auth sessions in sessionStorage while reading legacy/E2E localStorage once. */
function createAuthStorage(): StateStorage {
  const s = createSessionStorageAdapter();
  const ls = () => (typeof window !== "undefined" ? window.localStorage : null);
  return {
    getItem: (k) => s.getItem(k) ?? ls()?.getItem(k) ?? null,
    setItem: (k, v) => s.setItem(k, v),
    removeItem: (k) => (s.removeItem(k), void ls()?.removeItem(k)),
  };
}

interface AuthState {
  user: User | null;
  setAuth: (user: User) => void;
  clearAuth: () => void;
  isAuthenticated: () => boolean;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      setAuth: (user) => set({ user }),
      clearAuth: () => set({ user: null }),
      isAuthenticated: () => get().user !== null,
    }),
    {
      name: "auth-storage",
      storage: createJSONStorage(createAuthStorage),
    },
  ),
);
