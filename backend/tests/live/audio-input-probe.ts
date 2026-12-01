import 'dotenv/config';
import { GoogleGenAI, Modality } from '@google/genai';
import { readFile } from 'node:fs/promises';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY!, httpOptions: { apiVersion: 'v1beta' } });
// Use the previously generated TTS sample as microphone input.
const wav = await readFile('samples/tts/Charon.wav');
const pcm = wav.subarray(44);
// 24k -> 16k, mono 16-bit
const src = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.length / 2));
const dst = new Int16Array(Math.floor(src.length * (16000 / 24000)));
for (let i = 0; i < dst.length; i++) {
  const pos = i * (24000 / 16000);
  const a = Math.floor(pos), b = Math.min(a + 1, src.length - 1);
  dst[i] = Math.round(src[a] * (1 - (pos - a)) + src[b] * (pos - a));
}

let setup = false;
const session = await ai.live.connect({
  model: 'gemini-3.8-live',
  config: {
    responseModalities: [Modality.AUDIO],
    speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Charon' } } },
    systemInstruction: { parts: [{ text: 'You are a concise assistant. Reply in one sentence.' }] },
    inputAudioTranscription: {},
    outputAudioTranscription: {},
  },
  callbacks: {
    onmessage: (m) => {
      if (m.setupComplete) { setup = true; return; }
      const s = m.serverContent;
      if (!s) return;
      if (s.inputTranscription) console.log('INPUT', JSON.stringify(s.inputTranscription));
      if (s.interimInputTranscription) console.log('INTERIM', JSON.stringify(s.interimInputTranscription));
      if (s.outputTranscription) console.log('OUTPUT', JSON.stringify(s.outputTranscription));
      if (s.modelTurn) console.log('MODELTURN', s.modelTurn.parts?.map(p => p.inlineData ? 'audio' : p.text).join(','));
      if (s.interrupted) console.log('INTERRUPTED');
      if (s.turnComplete) console.log('TURN COMPLETE');
    },
    onerror: (e) => console.log('ERROR', e.message),
    onclose: (e) => console.log('CLOSE', e.reason),
  },
});
while (!setup) await new Promise(r => setTimeout(r, 50));

for (let offset = 0; offset < dst.length; offset += 1600) {
  const chunk = Buffer.from(dst.slice(offset, offset + 1600).buffer);
  session.sendRealtimeInput({ audio: { data: chunk.toString('base64'), mimeType: 'audio/pcm;rate=16000' } });
  await new Promise(r => setTimeout(r, 100));
}
session.sendRealtimeInput({ audioStreamEnd: true });
await new Promise(r => setTimeout(r, 12000));
session.close();
