import { create } from "zustand";
import { persist } from "zustand/middleware";
import { apiJson } from "../services/api";

export type AuthUser = { id: string; email: string; name?: string };

type State = {
  token: string | null;
  user: AuthUser | null;
  setSession: (token: string, user: AuthUser) => void;
  logout: () => void;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name?: string) => Promise<void>;
};

export const useAuthStore = create<State>()(
  persist(
    (set) => ({
      token: null,
      user: null,
      setSession: (token, user) => set({ token, user }),
      logout: () => set({ token: null, user: null }),
      login: async (email, password) => {
        const res = await apiJson<{ token: string; user: AuthUser }>("/auth/login", {
          method: "POST",
          body: JSON.stringify({ email, password }),
        });
        set({ token: res.token, user: res.user });
      },
      register: async (email, password, name) => {
        const res = await apiJson<{ token: string; user: AuthUser }>("/auth/register", {
          method: "POST",
          body: JSON.stringify({ email, password, name }),
        });
        set({ token: res.token, user: res.user });
      },
    }),
    { name: "pdf-platform-auth" },
  ),
);
