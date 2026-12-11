import type { User } from "@medbrains/types";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { createSessionStorageAdapter } from "./platform-storage.js";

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
      storage: createJSONStorage(createSessionStorageAdapter),
    },
  ),
);
