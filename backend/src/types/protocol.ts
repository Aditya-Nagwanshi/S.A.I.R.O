/**
 * Wire protocol shared between the S.A.I.R.O. browser client and backend.
 *
 * Keep this file in sync with frontend/src/types/protocol.ts. The backend is
 * the authority: audio is always mono 16-bit little-endian PCM, 16 kHz uplink
 * and 24 kHz downlink.
 */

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

export type LiveClientMessage =
  | { type: 'text'; text: string }
  | { type: 'audio_stream_end' }
  | { type: 'ping'; t?: number }
  | { type: 'end' };

export interface VoiceOption {
  id: string;
  label: string;
  tone: string;
  description: string;
  recommended: boolean;
}

export interface SessionConfig {
  voice: string;
  persona: string;
  customPersona?: string;
  language: 'auto' | 'en-IN' | 'hi-IN' | 'hinglish';
  responseStyle: 'concise' | 'balanced' | 'detailed';
  memory: string[];
  userName?: string;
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
