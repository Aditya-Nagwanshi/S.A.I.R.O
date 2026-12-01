import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';
import { writeFile, mkdir } from 'node:fs/promises';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY!, httpOptions: { apiVersion: 'v1beta' } });
await mkdir('samples/tts', { recursive: true });

for (const voice of ['Charon', 'Algenib', 'Orus']) {
  try {
    const interaction = await ai.interactions.create({
      model: process.env.GEMINI_TTS_MODEL ?? 'gemini-3.8-flash-tts',
      input: [
        {
          type: 'user_input',
          content: [
            {
              type: 'text',
              text: 'Systems online. Tell me what needs to be done, and I will decide how it gets done.',
              annotations: [{ type: 'speech_metadata', style: 'calm, deep, confident, cinematic' }],
            },
          ],
        },
      ],
      response_format: { type: 'audio', mime_type: 'audio/wav' },
      generation_config: { speech_config: [{ voice }] },
    });
    const data = interaction.output_audio?.data;
    if (!data) {
      console.log(voice, 'NO AUDIO', JSON.stringify(interaction).slice(0, 400));
      continue;
    }
    const buf = Buffer.from(data, 'base64');
    await writeFile(`samples/tts/${voice}.wav`, buf);
    console.log(voice, 'OK', buf.length, 'bytes', buf.subarray(0, 4).toString());
  } catch (error) {
    console.error(voice, 'FAILED', error instanceof Error ? error.message : error);
  }
}
