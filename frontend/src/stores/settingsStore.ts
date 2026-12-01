import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { DEFAULT_SETTINGS, STORAGE_KEYS, type SairoSettings } from '../types';

interface SettingsState extends SairoSettings {
  update: (patch: Partial<SairoSettings>) => void;
  reset: () => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      update: (patch) => set((state) => ({ ...state, ...patch })),
      reset: () => set({ ...DEFAULT_SETTINGS }),
    }),
    {
      name: STORAGE_KEYS.settings,
      version: 1,
      partialize: (state) => {
        const { update: _update, reset: _reset, ...settings } = state;
        return settings;
      },
    },
  ),
);
