import { create } from "zustand";
import { persist } from "zustand/middleware";

type UiState = {
  dark: boolean;
  toggleDark: () => void;
};

export const useUiStore = create<UiState>()(
  persist(
    (set, get) => ({
      dark: false,
      toggleDark: () => {
        const next = !get().dark;
        set({ dark: next });
        document.documentElement.classList.toggle("dark", next);
      },
    }),
    {
      name: "pdf-platform-ui",
      onRehydrateStorage: () => (state) => {
        if (state?.dark) document.documentElement.classList.add("dark");
      },
    },
  ),
);
