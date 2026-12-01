/**
 * Browser-side mirror of backend/src/types/protocol.ts.
 * The backend remains authoritative for all limits and validation.
 */

export type LiveLanguage = 'auto' | 'en-IN' | 'hi-IN' | 'hinglish';
export type ResponseStyle = 'concise' | 'balanced' | 'detailed';

export interface SessionSettings {
  voice: string;
  persona: string;
  customPersona?: string;
  language: LiveLanguage;
  responseStyle: ResponseStyle;
  memory: string[];
  userName?: string;
}

export type LiveServerEvent =
  | {
      type: 'ready';
      sessionId: string;
      model: string;
      voice: string;
      inputSampleRate: 16000;
      outputSampleRate: 24000;
      resumed: boolean;
      limits: { maxSeconds: number; maxTurns: number };
    }
  | { type: 'state'; state: 'connecting' | 'ready' | 'reconnecting' | 'closed' }
  | {
      type: 'transcript';
      role: 'user' | 'model';
      text: string;
      final: boolean;
      turnId: string;
    }
  | { type: 'turn_start'; turnId: string }
  | {
      type: 'turn_complete';
      turnId: string;
      reason: 'complete' | 'interrupted' | 'reconnecting';
    }
  | { type: 'interrupted' }
  | {
      type: 'usage';
      turns: number;
      secondsUsed: number;
      requests: number;
      tokens?: number;
    }
  | { type: 'reconnecting'; attempt: number; delayMs: number; message: string }
  | {
      type: 'error';
      code: string;
      message: string;
      retryable: boolean;
      fatal: boolean;
    }
  | { type: 'pong'; t: number };

export interface VoiceOption {
  id: string;
  label: string;
  tone: string;
  description: string;
  recommended: boolean;
}

export interface PersonaOption {
  id: string;
  label: string;
  description: string;
}

export interface PublicCapabilities {
  liveModel: string;
  textModel: string;
  ttsEnabled: boolean;
  accessCodeRequired: boolean;
  voices: VoiceOption[];
  defaultVoice: string;
  limits: {
    maxSeconds: number;
    maxTurns: number;
    maxAudioBytes: number;
    sessionTtlSeconds: number;
  };
}

export interface SessionBootstrap {
  token: string;
  expiresAt: number;
  sessionId: string;
  capabilities: PublicCapabilities;
}

export interface UsageSnapshot {
  turns: number;
  secondsUsed: number;
  requests: number;
  tokens?: number;
}
