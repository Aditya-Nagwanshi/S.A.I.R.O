import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { STORAGE_KEYS, type TranscriptMessage, type TranscriptRole } from '../types';

const MAX_MESSAGES = 160;

function id(prefix: string): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return `${prefix}_${crypto.randomUUID()}`;
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

interface ConversationState {
  messages: TranscriptMessage[];
  addUserMessage: (text: string) => string;
  beginAssistantMessage: () => string;
  appendToMessage: (messageId: string, delta: string) => void;
  finishMessage: (messageId: string, error?: boolean) => void;
  upsertTranscript: (
    role: 'user' | 'model',
    text: string,
    final: boolean,
    turnId: string,
  ) => void;
  completeTurn: (turnId: string) => void;
  addSystemMessage: (text: string, error?: boolean) => void;
  clear: () => void;
  finalizeStreaming: () => void;
  export: () => string;
}

export const useConversationStore = create<ConversationState>()(
  persist(
    (set, get) => ({
      messages: [],
      addUserMessage: (text) => {
        const messageId = id('u');
        const message: TranscriptMessage = {
          id: messageId,
          role: 'user',
          text: text.trim(),
          timestamp: Date.now(),
          final: true,
        };
        set((state) => ({ messages: [...state.messages, message].slice(-MAX_MESSAGES) }));
        return messageId;
      },
      beginAssistantMessage: () => {
        const messageId = id('m');
        const message: TranscriptMessage = {
          id: messageId,
          role: 'model',
          text: '',
          timestamp: Date.now(),
          final: false,
          streaming: true,
        };
        set((state) => ({ messages: [...state.messages, message].slice(-MAX_MESSAGES) }));
        return messageId;
      },
      appendToMessage: (messageId, delta) =>
        set((state) => ({
          messages: state.messages.map((message) =>
            message.id === messageId
              ? { ...message, text: message.text + delta, streaming: true }
              : message,
          ),
        })),
      finishMessage: (messageId, error) =>
        set((state) => ({
          messages: state.messages.map((message) =>
            message.id === messageId
              ? { ...message, final: true, streaming: false, error: Boolean(error) }
              : message,
          ),
        })),
      upsertTranscript: (role, text, final, turnId) =>
        set((state) => {
          const index = state.messages.findIndex(
            (message) => message.turnId === turnId && message.role === role,
          );
          if (index >= 0) {
            const next = [...state.messages];
            next[index] = {
              ...next[index],
              text,
              final,
              streaming: !final,
              timestamp: next[index].timestamp || Date.now(),
            };
            return { messages: next };
          }
          const message: TranscriptMessage = {
            id: id(role === 'user' ? 'u' : 'm'),
            role: role as TranscriptRole,
            text,
            timestamp: Date.now(),
            turnId,
            final,
            streaming: !final,
          };
          return { messages: [...state.messages, message].slice(-MAX_MESSAGES) };
        }),
      completeTurn: (turnId) =>
        set((state) => ({
          messages: state.messages.map((message) =>
            message.turnId === turnId
              ? { ...message, final: true, streaming: false }
              : message,
          ),
        })),
      addSystemMessage: (text, error) =>
        set((state) => {
          const message: TranscriptMessage = {
            id: id('s'),
            role: 'system',
            text,
            timestamp: Date.now(),
            final: true,
            error: Boolean(error),
          };
          return {
            messages: [...state.messages, message].slice(-MAX_MESSAGES),
          };
        }),
      clear: () => set({ messages: [] }),
      finalizeStreaming: () =>
        set((state) => ({
          messages: state.messages.map((message) =>
            message.streaming ? { ...message, streaming: false, final: true } : message,
          ),
        })),
      export: () => {
        const lines = get().messages.map((message) => {
          const who = message.role === 'user' ? 'YOU' : message.role === 'model' ? 'S.A.I.R.O.' : 'SYSTEM';
          const time = new Date(message.timestamp).toLocaleString('en-IN', {
            timeZone: 'Asia/Kolkata',
            hour12: false,
          });
          return `[${time}] ${who}: ${message.text}`;
        });
        return [
          'S.A.I.R.O. — DIALOGUE LOG',
          `Exported: ${new Date().toISOString()}`,
          '------------------------------------------------------------',
          ...lines,
          '------------------------------------------------------------',
          'End of log.',
        ].join('\n');
      },
    }),
    {
      name: STORAGE_KEYS.transcript,
      version: 1,
      storage: createJSONStorage(() => sessionStorage),
      partialize: (state) => ({ messages: state.messages }),
    },
  ),
);
