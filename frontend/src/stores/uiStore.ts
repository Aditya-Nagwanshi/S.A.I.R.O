import { create } from 'zustand';
import type {
  ConnectionState,
  Phase,
  SairoNotice,
  VoiceStats,
} from '../types';
import type { PublicCapabilities } from '../types/protocol';
import type { HealthResponse } from '../services/api';

export type ApiStatus = 'checking' | 'online' | 'offline';

export interface SessionLimits {
  maxSeconds: number;
  maxTurns: number;
}

interface UiState {
  phase: Phase;
  connection: ConnectionState;
  apiStatus: ApiStatus;
  health: HealthResponse | null;
  capabilities: PublicCapabilities | null;
  limits: SessionLimits | null;
  voiceActive: boolean;
  starting: boolean;
  micMuted: boolean;
  textBusy: boolean;
  previewingVoice: string | null;
  transcriptOpen: boolean;
  settingsOpen: boolean;
  accessPromptOpen: boolean;
  accessError: string;
  accessPending: boolean;
  latencyMs: number | null;
  reconnectAttempt: number;
  stats: VoiceStats;
  notices: SairoNotice[];

  setPhase: (phase: Phase) => void;
  setConnection: (connection: ConnectionState) => void;
  setApiStatus: (status: ApiStatus) => void;
  setHealth: (health: HealthResponse | null) => void;
  setCapabilities: (capabilities: PublicCapabilities | null) => void;
  setVoiceActive: (active: boolean) => void;
  setStarting: (starting: boolean) => void;
  setMicMuted: (muted: boolean) => void;
  setTextBusy: (busy: boolean) => void;
  setPreviewingVoice: (voice: string | null) => void;
  setTranscriptOpen: (open: boolean) => void;
  toggleTranscript: () => void;
  setSettingsOpen: (open: boolean) => void;
  openAccessPrompt: (error?: string) => void;
  closeAccessPrompt: () => void;
  setAccessError: (error: string) => void;
  setAccessPending: (pending: boolean) => void;
  setLatency: (ms: number | null) => void;
  setReconnectAttempt: (attempt: number) => void;
  setStats: (patch: Partial<VoiceStats>) => void;
  resetStats: () => void;
  pushNotice: (notice: Omit<SairoNotice, 'id'> & { id?: string; ttlMs?: number }) => string;
  dismissNotice: (id: string) => void;
  clearNotices: () => void;
}

const EMPTY_STATS: VoiceStats = {
  latencyMs: null,
  turns: 0,
  secondsUsed: 0,
  tokens: null,
};

let noticeCounter = 0;

export const useUiStore = create<UiState>()((set, get) => ({
  phase: 'idle',
  connection: 'offline',
  apiStatus: 'checking',
  health: null,
  capabilities: null,
  limits: null,
  voiceActive: false,
  starting: false,
  micMuted: false,
  textBusy: false,
  previewingVoice: null,
  transcriptOpen: false,
  settingsOpen: false,
  accessPromptOpen: false,
  accessError: '',
  accessPending: false,
  latencyMs: null,
  reconnectAttempt: 0,
  stats: { ...EMPTY_STATS },
  notices: [],

  setPhase: (phase) => set({ phase }),
  setConnection: (connection) => set({ connection }),
  setApiStatus: (apiStatus) => set({ apiStatus }),
  setHealth: (health) => set({ health }),
  setCapabilities: (capabilities) =>
    set({
      capabilities,
      limits: capabilities
        ? { maxSeconds: capabilities.limits.maxSeconds, maxTurns: capabilities.limits.maxTurns }
        : null,
    }),
  setVoiceActive: (voiceActive) => set({ voiceActive }),
  setStarting: (starting) => set({ starting }),
  setMicMuted: (micMuted) => set({ micMuted }),
  setTextBusy: (textBusy) => set({ textBusy }),
  setPreviewingVoice: (previewingVoice) => set({ previewingVoice }),
  setTranscriptOpen: (transcriptOpen) => set({ transcriptOpen }),
  toggleTranscript: () => set((state) => ({ transcriptOpen: !state.transcriptOpen })),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  openAccessPrompt: (error = '') =>
    set({ accessPromptOpen: true, accessError: error, accessPending: false }),
  closeAccessPrompt: () => set({ accessPromptOpen: false, accessError: '', accessPending: false }),
  setAccessError: (accessError) => set({ accessError }),
  setAccessPending: (accessPending) => set({ accessPending }),
  setLatency: (latencyMs) =>
    set((state) => ({
      latencyMs,
      stats: { ...state.stats, latencyMs },
    })),
  setReconnectAttempt: (reconnectAttempt) => set({ reconnectAttempt }),
  setStats: (patch) => set((state) => ({ stats: { ...state.stats, ...patch } })),
  resetStats: () => set({ stats: { ...EMPTY_STATS } }),

  pushNotice: (notice) => {
    const id = notice.id ?? `notice_${++noticeCounter}`;
    const entry: SairoNotice = {
      id,
      tone: notice.tone,
      title: notice.title,
      message: notice.message,
      actionLabel: notice.actionLabel,
      onAction: notice.onAction,
    };
    set((state) => ({
      notices: [...state.notices.filter((item) => item.id !== id), entry].slice(-4),
    }));
    const ttl = notice.ttlMs ?? (notice.tone === 'error' ? 11_000 : 6_000);
    if (ttl > 0) {
      window.setTimeout(() => {
        if (get().notices.some((item) => item.id === id)) get().dismissNotice(id);
      }, ttl);
    }
    return id;
  },
  dismissNotice: (id) =>
    set((state) => ({ notices: state.notices.filter((notice) => notice.id !== id) })),
  clearNotices: () => set({ notices: [] }),
}));
