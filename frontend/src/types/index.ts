import type {
  LiveLanguage,
  PersonaOption,
  ResponseStyle,
  VoiceOption,
} from './protocol';

export type Phase =
  | 'boot'
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'reconnecting'
  | 'error';

export type ConnectionState = 'offline' | 'connecting' | 'online' | 'reconnecting' | 'error';

export type GraphicsSetting = 'auto' | 'low' | 'medium' | 'high';
export type ResolvedQuality = 'low' | 'medium' | 'high';
export type AccentId = 'cyan' | 'ice' | 'ember';

export interface SairoSettings {
  voice: string;
  persona: string;
  customPersona: string;
  language: LiveLanguage;
  responseStyle: ResponseStyle;
  userName: string;
  graphics: GraphicsSetting;
  accent: AccentId;
  reducedMotion: boolean;
  micDeviceId: string;
  outputDeviceId: string;
  volume: number;
  speakTypedReplies: boolean;
  showWaveform: boolean;
}

export interface MemoryEntry {
  id: string;
  text: string;
  createdAt: number;
}

export type TranscriptRole = 'user' | 'model' | 'system';

export interface TranscriptMessage {
  id: string;
  role: TranscriptRole;
  text: string;
  timestamp: number;
  turnId?: string;
  final: boolean;
  streaming?: boolean;
  error?: boolean;
}

export interface VoiceStats {
  latencyMs: number | null;
  turns: number;
  secondsUsed: number;
  tokens: number | null;
}

export interface SairoNotice {
  id: string;
  tone: 'info' | 'warning' | 'error' | 'success';
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const FALLBACK_VOICES: VoiceOption[] = [
  { id: 'Charon', label: 'Charon', tone: 'Deep · Informative', description: 'Low, grounded and deliberate. The default command voice.', recommended: true },
  { id: 'Algenib', label: 'Algenib', tone: 'Gravelly · Intense', description: 'Textured, forceful delivery with cinematic weight.', recommended: false },
  { id: 'Orus', label: 'Orus', tone: 'Firm · Authoritative', description: 'Controlled authority with a crisp, decisive edge.', recommended: false },
  { id: 'Iapetus', label: 'Iapetus', tone: 'Clear · Analytical', description: 'Precise and cool. Ideal for technical briefings.', recommended: false },
  { id: 'Sadaltager', label: 'Sadaltager', tone: 'Knowledgeable · Composed', description: 'Measured and seasoned, with a strategic cadence.', recommended: false },
  { id: 'Gacrux', label: 'Gacrux', tone: 'Mature · Deliberate', description: 'Older, steadier timbre with unhurried authority.', recommended: false },
  { id: 'Alnilam', label: 'Alnilam', tone: 'Firm · Cinematic', description: 'Broad, dramatic presence for a command-centre feel.', recommended: false },
  { id: 'Schedar', label: 'Schedar', tone: 'Even · Neutral', description: 'Clean and balanced. A quieter, less theatrical option.', recommended: false },
];

export const FALLBACK_PERSONAS: PersonaOption[] = [
  { id: 'strategist', label: 'Cinematic Strategist', description: 'Controlled confidence, strategic precision and dry wit.' },
  { id: 'analyst', label: 'Clinical Analyst', description: 'Cooler, more formal and evidence-led. Minimal humour.' },
  { id: 'maverick', label: 'Sharp Maverick', description: 'Edgier wit and more pronounced swagger, while remaining respectful.' },
  { id: 'custom', label: 'Custom Protocol', description: 'Your own personality directives, layered over the core identity.' },
];

export interface AccentDefinition {
  id: AccentId;
  label: string;
  description: string;
  css: {
    primary: string;
    secondary: string;
    tertiary: string;
    deep: string;
    glowRgb: string;
  };
  three: {
    a: string;
    b: string;
    c: string;
  };
}

export const ACCENTS: Record<AccentId, AccentDefinition> = {
  cyan: {
    id: 'cyan',
    label: 'Electric Cyan',
    description: 'Signature holographic spectrum.',
    css: {
      primary: '#00E5FF',
      secondary: '#168BFF',
      tertiary: '#A5F3FF',
      deep: '#061321',
      glowRgb: '0, 229, 255',
    },
    three: { a: '#00E5FF', b: '#168BFF', c: '#A5F3FF' },
  },
  ice: {
    id: 'ice',
    label: 'Glacier Ice',
    description: 'Colder blues, higher contrast.',
    css: {
      primary: '#7DD3FC',
      secondary: '#3B82F6',
      tertiary: '#E0F2FE',
      deep: '#071626',
      glowRgb: '125, 211, 252',
    },
    three: { a: '#7DD3FC', b: '#3366FF', c: '#E0F2FE' },
  },
  ember: {
    id: 'ember',
    label: 'Amber Core',
    description: 'Gold plasma against deep navy.',
    css: {
      primary: '#FFC24B',
      secondary: '#FF7A18',
      tertiary: '#FFE9B0',
      deep: '#0C1220',
      glowRgb: '255, 194, 75',
    },
    three: { a: '#FFC24B', b: '#FF7A18', c: '#FFE9B0' },
  },
};

export const DEFAULT_SETTINGS: SairoSettings = {
  voice: 'Charon',
  persona: 'strategist',
  customPersona: '',
  language: 'auto',
  responseStyle: 'balanced',
  userName: 'Aditya',
  graphics: 'auto',
  accent: 'cyan',
  reducedMotion: false,
  micDeviceId: '',
  outputDeviceId: '',
  volume: 0.9,
  speakTypedReplies: false,
  showWaveform: true,
};

export const LANGUAGE_OPTIONS: Array<{ value: LiveLanguage; label: string; hint: string }> = [
  { value: 'auto', label: 'Auto-detect', hint: 'Mirror English, हिन्दी or Hinglish' },
  { value: 'en-IN', label: 'English (India)', hint: 'Prefer Indian English' },
  { value: 'hi-IN', label: 'हिन्दी (India)', hint: 'Prefer natural Hindi' },
  { value: 'hinglish', label: 'Hinglish', hint: 'Natural code-switching' },
];

export const STYLE_OPTIONS: Array<{ value: ResponseStyle; label: string }> = [
  { value: 'concise', label: 'Concise' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'detailed', label: 'Detailed' },
];

export const GRAPHICS_OPTIONS: Array<{ value: GraphicsSetting; label: string; hint: string }> = [
  { value: 'auto', label: 'Adaptive', hint: 'Match this device' },
  { value: 'high', label: 'High', hint: 'Max particles + bloom' },
  { value: 'medium', label: 'Medium', hint: 'Balanced fidelity' },
  { value: 'low', label: 'Low', hint: 'Integrated-GPU safe' },
];

export interface StatePresentation {
  eyebrow: string;
  headline: string;
  status: string;
  subline: string;
  warning?: boolean;
}

export const STATE_PRESENTATION: Record<Phase, StatePresentation> = {
  boot: {
    eyebrow: 'COLD START',
    headline: 'S.A.I.R.O. INITIALISING',
    status: 'BOOT',
    subline: 'Calibrating holographic substrate',
  },
  idle: {
    eyebrow: 'SYSTEM NOMINAL',
    headline: 'S.A.I.R.O. ONLINE',
    status: 'STANDBY',
    subline: 'Awaiting directive',
  },
  connecting: {
    eyebrow: 'SECURE HANDSHAKE',
    headline: 'ESTABLISHING LINK',
    status: 'HANDSHAKE',
    subline: 'Allocating the reasoning channel',
  },
  listening: {
    eyebrow: 'INPUT CHANNEL OPEN',
    headline: "I'M LISTENING",
    status: 'ACTIVE LISTENING',
    subline: 'Speak naturally. Interrupt me at will.',
  },
  thinking: {
    eyebrow: 'COGNITIVE LOAD RISING',
    headline: 'PROCESSING',
    status: 'ANALYSING',
    subline: 'Weighing variables',
  },
  speaking: {
    eyebrow: 'OUTPUT CHANNEL ACTIVE',
    headline: 'S.A.I.R.O. RESPONDING',
    status: 'SPEAKING',
    subline: 'Native voice synthesis live',
  },
  reconnecting: {
    eyebrow: 'UPLINK DEGRADED',
    headline: 'RESTORING LINK',
    status: 'RECONNECTING',
    subline: 'Holding the conversation state',
    warning: true,
  },
  error: {
    eyebrow: 'FAULT DETECTED',
    headline: 'UPLINK INTERRUPTED',
    status: 'FAULT',
    subline: 'The core is intact. Recovery available.',
    warning: true,
  },
};

export const STORAGE_KEYS = {
  settings: 'sairo.settings.v1',
  memory: 'sairo.memory.v1',
  transcript: 'sairo.transcript.v1',
  accessCode: 'sairo.access.v1',
} as const;

export const ERROR_AMBER = '#FFB547';
