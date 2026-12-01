import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { STORAGE_KEYS, type MemoryEntry } from '../types';

const MAX_ENTRIES = 12;
const MAX_LENGTH = 280;

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `mem_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

interface MemoryState {
  entries: MemoryEntry[];
  add: (text: string) => { ok: boolean; message: string };
  remove: (id: string) => void;
  clear: () => void;
  texts: () => string[];
}

export const useMemoryStore = create<MemoryState>()(
  persist(
    (set, get) => ({
      entries: [],
      add: (text) => {
        const trimmed = text.trim();
        if (!trimmed) return { ok: false, message: 'Memory entry is empty.' };
        if (trimmed.length > MAX_LENGTH) {
          return { ok: false, message: `Keep memory entries under ${MAX_LENGTH} characters.` };
        }
        if (get().entries.length >= MAX_ENTRIES) {
          return {
            ok: false,
            message: `Memory is limited to ${MAX_ENTRIES} entries. Remove one before adding another.`,
          };
        }
        if (get().entries.some((entry) => entry.text.toLowerCase() === trimmed.toLowerCase())) {
          return { ok: false, message: 'That memory already exists.' };
        }
        set((state) => ({
          entries: [{ id: newId(), text: trimmed, createdAt: Date.now() }, ...state.entries],
        }));
        return { ok: true, message: 'Saved. Future sessions will receive this context.' };
      },
      remove: (id) => set((state) => ({ entries: state.entries.filter((entry) => entry.id !== id) })),
      clear: () => set({ entries: [] }),
      texts: () => get().entries.map((entry) => entry.text),
    }),
    {
      name: STORAGE_KEYS.memory,
      version: 1,
      partialize: (state) => ({ entries: state.entries }),
    },
  ),
);
