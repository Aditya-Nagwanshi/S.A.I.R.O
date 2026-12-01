export type AudioSource = 'none' | 'mic' | 'output';

export interface AudioLevels {
  rms: number;
  bass: number;
  mid: number;
  treble: number;
  source: AudioSource;
  playbackActive: boolean;
  micActive: boolean;
}

const PLAYER_WORKLET = /* js */ `
class SairoPlayer extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunks = [];
    this.index = 0;
    this.pos = 0;
    this.playing = false;
    this.remaining = 0;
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
registerProcessor('sairo-player', SairoPlayer);
`;

const CAPTURE_WORKLET = /* js */ `
class SairoCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    const capacity = 32768;
    this.ring = new Float32Array(capacity);
    this.capacity = capacity;
    this.write = 0;
    this.written = 0;
    this.read = 0;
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
registerProcessor('sairo-capture', SairoCapture);
`;

function workletUrl(source: string): string {
  return URL.createObjectURL(new Blob([source], { type: 'application/javascript' }));
}

export class MicrophoneError extends Error {
  readonly kind: 'denied' | 'missing' | 'busy' | 'unsupported' | 'unknown';

  constructor(message: string, kind: MicrophoneError['kind'] = 'unknown') {
    super(message);
    this.name = 'MicrophoneError';
    this.kind = kind;
  }
}

export class AudioEngine {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private outputAnalyser: AnalyserNode | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private player: AudioWorkletNode | null = null;
  private capture: AudioWorkletNode | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micStream: MediaStream | null = null;
  private ttsSource: AudioBufferSourceNode | null = null;
  private timeDomain = new Uint8Array(1024);
  private frequency = new Uint8Array(512);
  private levels: AudioLevels = {
    rms: 0,
    bass: 0,
    mid: 0,
    treble: 0,
    source: 'none',
    playbackActive: false,
    micActive: false,
  };
  private initPromise: Promise<void> | null = null;
  private vadTimer: number | null = null;
  private speechFrames = 0;
  private silenceFrames = 0;
  private bargeFrames = 0;
  private playbackStartedAt = 0;
  private captureEnabled = true;
  private disposed = false;

  onAudioChunk: ((chunk: ArrayBuffer) => void) | null = null;
  onBargeIn: (() => void) | null = null;
  onSpeechEnd: (() => void) | null = null;
  onPlaybackState: ((playing: boolean) => void) | null = null;

  async init(): Promise<void> {
    if (this.disposed) throw new Error('Audio engine disposed.');
    if (this.context && this.player && this.capture) return;
    if (this.initPromise) return this.initPromise;
    this.initPromise = this.initialise();
    try {
      await this.initPromise;
    } finally {
      this.initPromise = null;
    }
  }

  private async initialise(): Promise<void> {
    const AudioContextClass =
      window.AudioContext ??
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) {
      throw new AudioEngineError('Web Audio is not supported in this browser.');
    }
    const context = new AudioContextClass({ latencyHint: 'interactive' });
    this.context = context;
    if (context.state === 'suspended') await context.resume();

    const playerUrl = workletUrl(PLAYER_WORKLET);
    const captureUrl = workletUrl(CAPTURE_WORKLET);
    try {
      await context.audioWorklet.addModule(playerUrl);
      await context.audioWorklet.addModule(captureUrl);
    } finally {
      URL.revokeObjectURL(playerUrl);
      URL.revokeObjectURL(captureUrl);
    }

    this.master = context.createGain();
    this.master.gain.value = 0.9;
    this.outputAnalyser = context.createAnalyser();
    this.outputAnalyser.fftSize = 1024;
    this.outputAnalyser.smoothingTimeConstant = 0.78;

    this.player = new AudioWorkletNode(context, 'sairo-player', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    });
    this.player.connect(this.master);
    this.master.connect(this.outputAnalyser);
    this.outputAnalyser.connect(context.destination);

    this.player.port.onmessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; playing?: boolean };
      if (data.type === 'state' && typeof data.playing === 'boolean') {
        this.levels.playbackActive = data.playing;
        if (data.playing) this.playbackStartedAt = performance.now();
        this.onPlaybackState?.(data.playing);
        this.refreshSource();
      }
    };

    this.capture = new AudioWorkletNode(context, 'sairo-capture', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    });
    this.capture.port.onmessage = (event: MessageEvent) => {
      if (this.captureEnabled && this.onAudioChunk) this.onAudioChunk(event.data as ArrayBuffer);
    };
    const mute = context.createGain();
    mute.gain.value = 0;
    this.capture.connect(mute);
    mute.connect(context.destination);

    this.startVadLoop();
    this.timeDomain = new Uint8Array(this.outputAnalyser.fftSize);
    this.frequency = new Uint8Array(this.outputAnalyser.frequencyBinCount);
  }

  async startCapture(deviceId?: string): Promise<MediaStream> {
    await this.init();
    if (!this.context) throw new AudioEngineError('Audio context unavailable.');
    this.stopCapture();
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new MicrophoneError('This browser does not expose microphone capture.', 'unsupported');
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
        video: false,
      });
    } catch (error) {
      const name = error instanceof DOMException ? error.name : '';
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        throw new MicrophoneError(
          'Microphone permission was denied. Allow microphone access in your browser, then retry.',
          'denied',
        );
      }
      if (name === 'NotFoundError' || name === 'OverconstrainedError') {
        throw new MicrophoneError(
          'No usable microphone was found. Connect a microphone or choose another input.',
          'missing',
        );
      }
      if (name === 'NotReadableError' || name === 'AbortError') {
        throw new MicrophoneError(
          'The microphone is busy in another application. Release it and retry.',
          'busy',
        );
      }
      throw new MicrophoneError('The microphone could not be started.', 'unknown');
    }

    this.micStream = stream;
    this.micAnalyser = this.context.createAnalyser();
    this.micAnalyser.fftSize = 1024;
    this.micAnalyser.smoothingTimeConstant = 0.72;
    this.micSource = this.context.createMediaStreamSource(stream);
    this.micSource.connect(this.micAnalyser);
    if (this.capture) this.micAnalyser.connect(this.capture);
    this.levels.micActive = true;
    this.refreshSource();
    if (this.context.state === 'suspended') await this.context.resume();
    return stream;
  }

  stopCapture(): void {
    this.micStream?.getTracks().forEach((track) => track.stop());
    this.micStream = null;
    try {
      this.micSource?.disconnect();
    } catch {
      /* noop */
    }
    this.micSource = null;
    try {
      this.micAnalyser?.disconnect();
    } catch {
      /* noop */
    }
    this.micAnalyser = null;
    this.levels.micActive = false;
    this.levels.rms = 0;
    this.refreshSource();
  }

  setCaptureEnabled(enabled: boolean): void {
    this.captureEnabled = enabled;
  }

  enqueuePcm(data: ArrayBuffer): void {
    if (!this.player) return;
    const view = new DataView(data);
    const samples = new Float32Array(Math.floor(data.byteLength / 2));
    for (let index = 0; index < samples.length; index += 1) {
      samples[index] = view.getInt16(index * 2, true) / 32768;
    }
    if (samples.length === 0) return;
    this.player.port.postMessage({ type: 'push', samples: samples.buffer }, [samples.buffer]);
  }

  flushPlayback(): void {
    this.stopTts();
    try {
      this.player?.port.postMessage({ type: 'flush' });
    } catch {
      /* noop */
    }
    this.levels.playbackActive = false;
    this.refreshSource();
  }

  async playWavBase64(base64: string): Promise<number> {
    await this.init();
    if (!this.context || !this.master) throw new AudioEngineError('Audio context unavailable.');
    this.stopTts();
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    let buffer: AudioBuffer;
    try {
      buffer = await this.context.decodeAudioData(bytes.buffer);
    } catch {
      throw new AudioEngineError('The synthesized voice file could not be decoded.');
    }
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.master);
    this.ttsSource = source;
    this.levels.playbackActive = true;
    this.playbackStartedAt = performance.now();
    this.refreshSource();
    this.onPlaybackState?.(true);
    source.onended = () => {
      if (this.ttsSource === source) {
        this.ttsSource = null;
        this.levels.playbackActive = false;
        this.refreshSource();
        this.onPlaybackState?.(false);
      }
    };
    source.start();
    return buffer.duration * 1000;
  }

  isPlaying(): boolean {
    return this.levels.playbackActive;
  }

  setVolume(volume: number): void {
    const safe = Math.max(0, Math.min(1, volume));
    if (this.master && this.context) {
      this.master.gain.setTargetAtTime(safe, this.context.currentTime, 0.04);
    }
  }

  async setOutputDevice(deviceId: string): Promise<boolean> {
    await this.init();
    const context = this.context as AudioContext & {
      setSinkId?: (id: string) => Promise<void>;
      sinkId?: string;
    };
    if (!context?.setSinkId) return false;
    try {
      await context.setSinkId(deviceId || '');
      return true;
    } catch {
      return false;
    }
  }

  getSampleRate(): number {
    return this.context?.sampleRate ?? 48000;
  }

  getLevels(): Readonly<AudioLevels> {
    const analyser =
      this.levels.playbackActive || this.ttsSource
        ? this.outputAnalyser
        : this.micAnalyser ?? this.outputAnalyser;
    if (!analyser || !this.context) {
      this.levels.rms = 0;
      this.levels.bass = 0;
      this.levels.mid = 0;
      this.levels.treble = 0;
      return this.levels;
    }
    if (this.timeDomain.length !== analyser.fftSize) {
      this.timeDomain = new Uint8Array(analyser.fftSize);
    }
    if (this.frequency.length !== analyser.frequencyBinCount) {
      this.frequency = new Uint8Array(analyser.frequencyBinCount);
    }
    analyser.getByteTimeDomainData(this.timeDomain);
    analyser.getByteFrequencyData(this.frequency);

    let sum = 0;
    for (let index = 0; index < this.timeDomain.length; index += 1) {
      const value = (this.timeDomain[index] - 128) / 128;
      sum += value * value;
    }
    const rms = Math.min(1, Math.sqrt(sum / this.timeDomain.length) * 2.2);
    const binHz = this.context.sampleRate / analyser.fftSize;
    const band = (fromHz: number, toHz: number) => {
      const from = Math.max(0, Math.floor(fromHz / binHz));
      const to = Math.min(this.frequency.length - 1, Math.ceil(toHz / binHz));
      let total = 0;
      for (let index = from; index <= to; index += 1) total += this.frequency[index];
      return Math.min(1, total / Math.max(1, to - from + 1) / 200);
    };
    const bass = band(20, 250);
    const mid = band(250, 2200);
    const treble = band(2200, 9000);

    const smooth = (previous: number, next: number) => previous + (next - previous) * (next > previous ? 0.42 : 0.14);
    this.levels.rms = smooth(this.levels.rms, rms);
    this.levels.bass = smooth(this.levels.bass, bass);
    this.levels.mid = smooth(this.levels.mid, mid);
    this.levels.treble = smooth(this.levels.treble, treble);
    this.refreshSource();
    return this.levels;
  }

  getWaveform(target: Uint8Array): boolean {
    const analyser = this.levels.playbackActive ? this.outputAnalyser : this.micAnalyser;
    if (!analyser) {
      target.fill(128);
      return false;
    }
    analyser.getByteTimeDomainData(target as Uint8Array<ArrayBuffer>);
    return true;
  }

  private refreshSource(): void {
    this.levels.source = this.levels.micActive
      ? 'mic'
      : this.levels.playbackActive
        ? 'output'
        : 'none';
    if (this.levels.playbackActive) this.levels.source = 'output';
  }

  private startVadLoop(): void {
    if (this.vadTimer !== null) return;
    this.vadTimer = window.setInterval(() => {
      const analyser = this.micAnalyser;
      if (!analyser) {
        this.speechFrames = 0;
        this.silenceFrames = 0;
        this.bargeFrames = 0;
        return;
      }
      if (this.timeDomain.length !== analyser.fftSize) {
        this.timeDomain = new Uint8Array(analyser.fftSize);
      }
      analyser.getByteTimeDomainData(this.timeDomain);
      let sum = 0;
      for (let index = 0; index < this.timeDomain.length; index += 1) {
        const value = (this.timeDomain[index] - 128) / 128;
        sum += value * value;
      }
      const rms = Math.sqrt(sum / this.timeDomain.length);

      // Barge-in: the user speaks over S.A.I.R.O. Flush playback immediately.
      if (this.levels.playbackActive && !this.ttsSource) {
        if (performance.now() - this.playbackStartedAt > 320 && rms > 0.055) {
          this.bargeFrames += 1;
          if (this.bargeFrames >= 2) {
            this.bargeFrames = 0;
            this.flushPlayback();
            this.onBargeIn?.();
          }
        } else {
          this.bargeFrames = Math.max(0, this.bargeFrames - 1);
        }
      } else {
        this.bargeFrames = 0;
      }

      // End-of-speech signal for lower response latency.
      if (!this.levels.playbackActive) {
        if (rms > 0.028) {
          this.speechFrames += 1;
          this.silenceFrames = 0;
        } else if (this.speechFrames > 0) {
          this.silenceFrames += 1;
          if (this.silenceFrames >= 9) {
            this.speechFrames = 0;
            this.silenceFrames = 0;
            this.onSpeechEnd?.();
          }
        }
      } else {
        this.speechFrames = 0;
        this.silenceFrames = 0;
      }
    }, 80);
  }

  private stopVadLoop(): void {
    if (this.vadTimer !== null) {
      window.clearInterval(this.vadTimer);
      this.vadTimer = null;
    }
  }

  private stopTts(): void {
    if (this.ttsSource) {
      try {
        this.ttsSource.stop();
      } catch {
        /* already stopped */
      }
      this.ttsSource.onended = null;
      this.ttsSource = null;
    }
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    this.stopVadLoop();
    this.stopCapture();
    this.flushPlayback();
    try {
      this.player?.disconnect();
      this.capture?.disconnect();
      this.outputAnalyser?.disconnect();
      this.master?.disconnect();
    } catch {
      /* noop */
    }
    this.player = null;
    this.capture = null;
    this.outputAnalyser = null;
    this.master = null;
    if (this.context) {
      try {
        await this.context.close();
      } catch {
        /* noop */
      }
    }
    this.context = null;
    this.levels = {
      rms: 0,
      bass: 0,
      mid: 0,
      treble: 0,
      source: 'none',
      playbackActive: false,
      micActive: false,
    };
  }

  reset(): void {
    this.disposed = false;
  }
}

export class AudioEngineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AudioEngineError';
  }
}

export async function listInputDevices(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((device) => device.kind === 'audioinput');
}

export async function listOutputDevices(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((device) => device.kind === 'audiooutput');
}

export const audioEngine = new AudioEngine();
