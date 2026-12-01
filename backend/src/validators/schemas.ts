import { z } from 'zod';
import { PERSONA_IDS } from '../config/personas.js';
import { isSupportedVoice, resolveDefaultVoice } from '../config/voices.js';

const trimmed = (max: number) => z.string().trim().max(max);

export const MemoryEntrySchema = trimmed(280).min(1, 'Memory entries cannot be empty.');

export const SessionSettingsSchema = z.object({
  voice: z
    .string()
    .trim()
    .max(40)
    .refine((voice) => isSupportedVoice(voice), 'Unsupported voice.')
    .default(resolveDefaultVoice()),
  persona: z
    .string()
    .trim()
    .refine((persona) => PERSONA_IDS.has(persona), 'Unknown personality protocol.')
    .default('strategist'),
  customPersona: trimmed(1200).optional(),
  language: z.enum(['auto', 'en-IN', 'hi-IN', 'hinglish']).default('auto'),
  responseStyle: z.enum(['concise', 'balanced', 'detailed']).default('balanced'),
  memory: z.array(MemoryEntrySchema).max(12).default([]),
  userName: trimmed(40).optional(),
});

export const CreateSessionSchema = z.object({
  accessCode: trimmed(200).optional(),
  settings: SessionSettingsSchema.optional(),
});

export const ChatMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: trimmed(4000).min(1, 'Message cannot be empty.'),
});

export const ChatRequestSchema = z.object({
  messages: z.array(ChatMessageSchema).min(1).max(20),
});

export const TtsRequestSchema = z.object({
  text: trimmed(1200).min(1, 'Text is required.'),
  voice: z
    .string()
    .trim()
    .max(40)
    .refine((voice) => isSupportedVoice(voice), 'Unsupported voice.')
    .optional(),
  style: trimmed(120).optional(),
});

export const VoicePreviewSchema = z.object({
  voice: z
    .string()
    .trim()
    .max(40)
    .refine((voice) => isSupportedVoice(voice), 'Unsupported voice.'),
});

export const LiveTextMessageSchema = z.object({
  type: z.literal('text'),
  text: trimmed(2000).min(1, 'Text cannot be empty.'),
});

export const LiveClientMessageSchema = z.discriminatedUnion('type', [
  LiveTextMessageSchema,
  z.object({ type: z.literal('audio_stream_end') }),
  z.object({ type: z.literal('ping'), t: z.number().finite().optional() }),
  z.object({ type: z.literal('end') }),
]);

export type SessionSettingsInput = z.infer<typeof SessionSettingsSchema>;
export type CreateSessionInput = z.infer<typeof CreateSessionSchema>;
export type ChatRequestInput = z.infer<typeof ChatRequestSchema>;
export type TtsRequestInput = z.infer<typeof TtsRequestSchema>;

export function formatValidationError(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return 'Invalid request.';
  const location = issue.path.length ? `${issue.path.join('.')}: ` : '';
  return `${location}${issue.message}`;
}
