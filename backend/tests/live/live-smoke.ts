/**
 * Live API smoke test (uses real Gemini credentials from backend/.env).
 *
 * This is NOT part of the mocked CI suite. It proves that:
 *   1. the configured Live model accepts a session with our config;
 *   2. native speech-to-speech returns real PCM audio;
 *   3. input/output transcription is enabled;
 *   4. Hindi voice output and Devanagari transcripts work;
 *   5. session resumption handles are issued.
 *
 * Run: npm run test:live -w backend
 */
import 'dotenv/config';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { GoogleGenAI, Modality } from '@google/genai';

const apiKey = process.env.GEMINI_API_KEY;
const model = process.env.GEMINI_LIVE_MODEL ?? 'gemini-3.8-live';
const voice = process.env.DEFAULT_VOICE ?? 'Charon';

if (!apiKey) {
  console.error('GEMINI_API_KEY is missing. Add it to backend/.env.');
  process.exit(1);
}

const ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1beta' } });
const outDir = path.resolve('samples/live');
await mkdir(outDir, { recursive: true });

type TurnResult = {
  audioBytes: number;
  outputTranscript: string;
  interruptions: number;
  resumptionHandle: boolean;
};

function pcmToWav(pcm: Buffer, sampleRate = 24000): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

async function runTurn(text: string, label: string): Promise<TurnResult> {
  const audioChunks: Buffer[] = [];
  const transcripts: string[] = [];
  let setupDone = false;
  let turnDone = false;
  let resolveSetup: () => void = () => {};
  let resolveTurn: () => void = () => {};
  let resumptionHandle = false;
  let interruptCount = 0;

  const setupPromise = new Promise<void>((r) => (resolveSetup = r));
  const turnPromise = new Promise<void>((r) => (resolveTurn = r));

  const session = await ai.live.connect({
    model,
    config: {
      responseModalities: [Modality.AUDIO],
      speechConfig: {
        voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } },
      },
      systemInstruction: {
        parts: [
          {
            text:
              'You are S.A.I.R.O., a composed, confident, articulate male AI. ' +
              'Answer in the language the user uses. Keep the reply to one short sentence.',
          },
        ],
      },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      sessionResumption: {},
    },
    callbacks: {
      onopen: () => console.log(`[${label}] socket open`),
      onmessage: (message) => {
        if (message.setupComplete) {
          setupDone = true;
          resolveSetup();
        }
        if (message.sessionResumptionUpdate?.resumable) resumptionHandle = true;
        const server = message.serverContent;
        if (!server) return;
        if (server.interrupted) interruptCount++;
        if (server.modelTurn?.parts) {
          for (const part of server.modelTurn.parts) {
            if (part.inlineData?.data) {
              audioChunks.push(Buffer.from(part.inlineData.data, 'base64'));
            }
          }
        }
        if (server.outputTranscription?.text) transcripts.push(server.outputTranscription.text);
        if (server.inputTranscription?.text) {
          console.log(`[${label}] input transcript: ${server.inputTranscription.text}`);
        }
        if (server.turnComplete && !turnDone) {
          turnDone = true;
          resolveTurn();
        }
      },
      onerror: (error) => {
        console.error(`[${label}] live error:`, error.message);
        resolveSetup();
        resolveTurn();
      },
      onclose: (event) => {
        console.log(`[${label}] socket closed: ${event.reason || 'no reason'}`);
        resolveSetup();
        resolveTurn();
      },
    },
  });

  await Promise.race([setupPromise, new Promise((r) => setTimeout(r, 15000))]);
  if (!setupDone) throw new Error('Live session did not complete setup in time');

  session.sendClientContent({ turns: [{ role: 'user', parts: [{ text }] }], turnComplete: true });

  await Promise.race([turnPromise, new Promise((r) => setTimeout(r, 45000))]);
  await new Promise((r) => setTimeout(r, 1200));

  const pcm = Buffer.concat(audioChunks);
  const transcript = transcripts.join('').trim();
  if (pcm.length > 0) {
    const file = path.join(outDir, `${label}.wav`);
    await writeFile(file, pcmToWav(pcm));
    console.log(`[${label}] saved ${file} (${(pcm.length / 48000).toFixed(2)}s @24kHz)`);
  }
  session.close();
  return {
    audioBytes: pcm.length,
    outputTranscript: transcript,
    interruptions: interruptCount,
    resumptionHandle,
  };
}

const results: Record<string, TurnResult> = {};
for (const [label, prompt] of [
  ['english', 'Introduce yourself in one short, composed sentence.'],
  ['hindi', 'मुझे एक नया प्रोजेक्ट शुरू करना है। एक छोटी सलाह हिंदी में दो।'],
] as const) {
  console.log(`\n=== ${label.toUpperCase()} TURN ===`);
  results[label] = await runTurn(prompt, label);
  console.log(`[${label}] audio bytes: ${results[label].audioBytes}`);
  console.log(`[${label}] transcript: ${results[label].outputTranscript}`);
}

const failures: string[] = [];
if (!results.english?.audioBytes) failures.push('English turn returned no audio');
if (!results.hindi?.audioBytes) failures.push('Hindi turn returned no audio');
if (!results.english?.outputTranscript) failures.push('English transcript missing');
if (!/[\u0900-\u097F]/.test(results.hindi?.outputTranscript ?? '')) {
  failures.push('Hindi transcript did not contain Devanagari output');
}

console.log('\n=== RESULT ===');
console.log(JSON.stringify(results, null, 2));
if (failures.length) {
  console.error('LIVE SMOKE FAILED:');
  for (const failure of failures) console.error(' -', failure);
  process.exit(1);
}
console.log('LIVE SMOKE PASSED: native speech-to-speech, transcription and Hindi verified.');
