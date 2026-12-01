import type { VoiceOption } from '../types/protocol.js';
import { env } from './env.js';

/**
 * Curated Gemini Live / native-audio voices. These eight were selected for
 * masculine, composed or authoritative character. Every voice here is a
 * documented prebuilt Gemini voice and is validated before being sent to the
 * Live API. Users can audition each one from Settings (server-side TTS).
 */
export const VOICE_CATALOG: VoiceOption[] = [
  {
    id: 'Charon',
    label: 'Charon',
    tone: 'Deep · Informative',
    description: 'Low, grounded and deliberate. The default command voice.',
    recommended: true,
  },
  {
    id: 'Algenib',
    label: 'Algenib',
    tone: 'Gravelly · Intense',
    description: 'Textured, forceful delivery with cinematic weight.',
    recommended: false,
  },
  {
    id: 'Orus',
    label: 'Orus',
    tone: 'Firm · Authoritative',
    description: 'Controlled authority with a crisp, decisive edge.',
    recommended: false,
  },
  {
    id: 'Iapetus',
    label: 'Iapetus',
    tone: 'Clear · Analytical',
    description: 'Precise and cool. Ideal for technical briefings.',
    recommended: false,
  },
  {
    id: 'Sadaltager',
    label: 'Sadaltager',
    tone: 'Knowledgeable · Composed',
    description: 'Measured and seasoned, with a strategic cadence.',
    recommended: false,
  },
  {
    id: 'Gacrux',
    label: 'Gacrux',
    tone: 'Mature · Deliberate',
    description: 'Older, steadier timbre with unhurried authority.',
    recommended: false,
  },
  {
    id: 'Alnilam',
    label: 'Alnilam',
    tone: 'Firm · Cinematic',
    description: 'Broad, dramatic presence for a command-centre feel.',
    recommended: false,
  },
  {
    id: 'Schedar',
    label: 'Schedar',
    tone: 'Even · Neutral',
    description: 'Clean and balanced. A quieter, less theatrical option.',
    recommended: false,
  },
];

export const VOICE_IDS = new Set(VOICE_CATALOG.map((voice) => voice.id));

export function isSupportedVoice(voice: unknown): voice is string {
  return typeof voice === 'string' && VOICE_IDS.has(voice);
}

export function resolveDefaultVoice(): string {
  return isSupportedVoice(env.gemini.defaultVoice) ? env.gemini.defaultVoice : 'Charon';
}
