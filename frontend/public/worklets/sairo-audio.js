/*
 * S.A.I.R.O. audio worklets.
 *
 * Served as a same-origin static file so the production Content-Security-Policy
 * can stay at `script-src 'self'`. Loading worklets from `blob:` URLs requires
 * loosening CSP (Chrome evaluates worklet modules against script-src) and broke
 * voice initialisation on the deployed single-service build.
 *
 * Loaded once by `audioEngine.ts` via `audioWorklet.addModule()`.
 * Both processors are registered here; each addModule() call re-registers them,
 * so the engine only adds this file a single time.
 */

class SairoPlayer extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunks = [];
    this.index = 0;
    this.pos = 0;
    this.playing = false;
    this.remaining = 0;
    // Gemini Live returns 24 kHz PCM16; resample to the device rate.
    this.step = 24000 / sampleRate;
    this.last = 0;
    this.port.onmessage = (event) => {
      const data = event.data;
      if (!data) return;
      if (data.type === 'push' && data.samples) {
        const samples = new Float32Array(data.samples);
        this.chunks.push(samples);
        this.remaining += samples.length;
        if (!this.playing && this.remaining >= 1080) {
          this.playing = true;
          this.port.postMessage({ type: 'state', playing: true });
        }
      } else if (data.type === 'flush') {
        this.chunks = [];
        this.index = 0;
        this.pos = 0;
        this.remaining = 0;
        this.playing = false;
        this.last = 0;
        this.port.postMessage({ type: 'state', playing: false });
        this.port.postMessage({ type: 'flushed' });
      }
    };
  }

  process(_inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const channel = output[0];
    channel.fill(0);
    if (this.playing) {
      for (let i = 0; i < channel.length; i++) {
        while (this.index < this.chunks.length && this.pos >= this.chunks[this.index].length - 1) {
          this.last = this.chunks[this.index][this.chunks[this.index].length - 1] || this.last;
          this.remaining -= this.chunks[this.index].length;
          this.index += 1;
          this.pos = 0;
        }
        if (this.index >= this.chunks.length) {
          this.playing = false;
          this.remaining = 0;
          this.port.postMessage({ type: 'state', playing: false });
          break;
        }
        const chunk = this.chunks[this.index];
        const base = Math.floor(this.pos);
        const a = chunk[base] === undefined ? this.last : chunk[base];
        const b = chunk[base + 1] === undefined ? a : chunk[base + 1];
        const frac = this.pos - base;
        channel[i] = a + (b - a) * frac;
        this.pos += this.step;
      }
      if (this.index > 0) {
        this.chunks.splice(0, this.index);
        this.index = 0;
      }
    }
    for (let c = 1; c < output.length; c++) output[c].set(channel);
    return true;
  }
}

class SairoCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    const capacity = 32768;
    this.ring = new Float32Array(capacity);
    this.capacity = capacity;
    this.write = 0;
    this.written = 0;
    this.read = 0;
    // Downsample the device rate to the 16 kHz PCM16 Gemini expects.
    this.step = sampleRate / 16000;
    this.out = [];
    this.port.onmessage = (event) => {
      if (event.data && event.data.type === 'reset') {
        this.written = 0;
        this.read = 0;
        this.write = 0;
        this.out = [];
      }
    };
  }

  process(inputs) {
    const input = inputs[0] && inputs[0][0];
    if (!input) return true;
    for (let i = 0; i < input.length; i++) {
      this.ring[this.write] = input[i];
      this.write = (this.write + 1) % this.capacity;
      this.written += 1;
    }
    while (this.written - this.read >= this.step + 1) {
      const base = Math.floor(this.read);
      const frac = this.read - base;
      const a = this.ring[base % this.capacity];
      const b = this.ring[(base + 1) % this.capacity];
      const value = a + (b - a) * frac;
      this.out.push(Math.max(-32768, Math.min(32767, Math.round(value * 32767))));
      this.read += this.step;
      if (this.out.length >= 1600) {
        const packet = new Int16Array(this.out);
        this.port.postMessage(packet.buffer, [packet.buffer]);
        this.out = [];
      }
    }
    if (this.written - this.read > this.capacity * 0.75) {
      this.read = this.written;
    }
    return true;
  }
}

registerProcessor('sairo-player', SairoPlayer);
registerProcessor('sairo-capture', SairoCapture);
