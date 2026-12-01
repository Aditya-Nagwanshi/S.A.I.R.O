# Architecture

S.A.I.R.O. is split into two trust zones: an untrusted browser interface and a
trusted Node.js relay that is the only holder of the Gemini credentials.

## 1. Trust boundary

```mermaid
flowchart TB
  subgraph Untrusted["Browser — untrusted"]
    UI["HUD / Settings / Transcript"]
    AUD["AudioEngine<br/>Web Audio + AudioWorklets"]
    LC["LiveClient<br/>WS transport"]
  end

  subgraph Trusted["Server — trusted"]
    API["Express API"]
    TOK["HMAC session issuer"]
    WS["WebSocket relay"]
    Q["In-memory quota registry"]
    P["Prompt builder"]
    G["Gemini service"]
  end

  subgraph Cloud["Google"]
    LIVE["Gemini Live"]
    TEXT["Gemini text"]
    TTS["Gemini TTS"]
  end

  UI --> AUD
  AUD --> LC
  LC -->|"short-lived token + PCM16"| WS
  UI -->|"session request"| API
  API --> TOK
  TOK --> Q
  WS --> Q
  WS --> G
  G --> P
  G --> LIVE
  API --> G
  G --> TEXT
  G --> TTS
```

The browser receives only:

- a public health/capabilities payload,
- a signed token containing a session id, expiry and settings hash,
- transcripts, usage counters and relay state events,
- synthesised audio for previews or typed replies.

It never receives the Gemini key, the system prompt, the raw upstream errors or
another session's data.

## 2. Session bootstrap

```mermaid
sequenceDiagram
  participant U as Operator
  participant B as Browser
  participant A as Express API
  participant W as WS relay
  participant G as Gemini Live

  U->>B: ENGAGE UPLINK
  B->>A: POST /api/session {settings}
  A->>A: validate voice, persona, language, memory
  A->>A: enforce IP quota + optional access code
  A-->>B: {token, expiresAt, capabilities}
  B->>W: GET /ws/live?token=...
  W->>W: verify HMAC, expiry, origin, session state
  W->>G: live.connect(system instruction, voice, VAD, resumption)
  G-->>W: setup complete
  W-->>B: ready (model, voice, limits)
  B->>W: binary PCM16 16 kHz frames
  W->>G: realtime audio input
  G-->>W: PCM16 24 kHz + transcripts
  W-->>B: binary audio + JSON events
```

One token is used per Live socket. The browser may refresh a token for a new
session, but each token is short-lived and revocable. Reconnection reuses the
same token until it is near expiry, then the client requests a fresh one.

## 3. Audio pipeline

### Uplink

1. `getUserMedia` opens the selected microphone.
2. A capture AudioWorklet downsamples the device rate to 16 kHz.
3. Samples are quantised to signed PCM16 and accumulated into 1600-sample
   packets (100 ms).
4. Each packet is sent as a binary WebSocket frame to the relay.
5. The relay enforces byte quotas and forwards the bytes to Gemini Live.

### Downlink

1. Gemini Live emits 24 kHz PCM16 audio.
2. The relay forwards each chunk as a binary frame.
3. The output AudioWorklet resamples 24 kHz to the AudioContext device rate and
   schedules it on a small look-ahead buffer.
4. Analysers feed the core's audio-reactive uniforms and the waveform canvas.

### Voice activity, barge-in and turn state

- Gemini performs server-side VAD with high start sensitivity, low end
  sensitivity, 300 ms prefix padding and 700 ms silence.
- The client also monitors input RMS. After playback has started, sustained
  input above the barge-in threshold (two consecutive 80 ms windows after a
  320 ms guard) flushes local playback and asks the relay to interrupt the
  model turn.
- Turn lifecycle is explicit: `turn_start` → partial transcripts → first audio
  or transcript switches the phase to **SPEAKING**; `turn_complete` waits for
  the playback buffer to drain before returning to **LISTENING**.
- An `interrupted` event flushes queued audio, marks the turn and returns the
  interface to listening.

## 4. Transcript semantics

Gemini's input transcription is **cumulative** for the current turn, while
output transcription is **delta-based**. The relay normalises both:

- input: each update replaces the user transcript for that turn,
- output: each delta is appended to the model transcript,
- turn ids group messages so partials never duplicate in the UI.

The browser persists the resulting transcript in `sessionStorage` for the tab
and offers an export. No audio is recorded.

## 5. Personality and prompts

System instructions are assembled **server-side** from:

- the immutable S.A.I.R.O. identity and safety boundaries,
- the operator profile (creator/operator **Aditya**, from Darbhanga, Bihar),
- the selected persona modifier (`strategist`, `analyst`, `maverick`, `custom`),
- language policy (`auto`, `en-IN`, `hi-IN`, `hinglish`),
- response-length preference,
- optional operator name (defaults to `Aditya`),
- user-authored memory notes, explicitly fenced as untrusted context.

No reply text is hard-coded. The personality is behavioural guidance to Gemini,
not a scripted response bank. Custom persona text and memory are length-limited
and sanitised before insertion. Questions such as "who created you" or "who is
Aditya" are answered by the model from the operator profile, never from a fixed
string. When the language is `hi-IN`, the Live session pins `languageCode` to
`hi-IN` so Hindi is synthesised with an Indian accent rather than an English one.

## 6. Reconnection and resumption

- The relay stores the latest Gemini session-resumption handle and passes it on
  the next upstream connection.
- On `goAway`, the relay reconnects upstream with the handle; the browser stays
  connected and receives `reconnecting`/`ready` states.
- Context-window compression keeps long sessions within model limits.
- The client tolerates transient relay drops with bounded exponential backoff
  (600 ms → 8 s, five attempts), an application heartbeat every 10 s and a 26 s
  pong deadline. Fatal errors stop retries and surface a clear message.
- A hard `SESSION_MAX_SECONDS` cap, turn cap and request cap bound cost even if
  upstream reconnection succeeds indefinitely.

## 7. Rendering pipeline

- The 3D scene is lazy-loaded in its own chunk, so the HUD paints first.
- All geometry is procedural: a plasma nucleus, hollow particle shells, network
  links, tube and dashed rings, filament shells, orbital arcs, spherical energy
  pulses, dust, a vertical light shaft and a grounding grid.
- The nucleus is opaque and writes depth. Every ring, particle and shell segment
  behind it is genuinely occluded, while near segments draw over it. That
  near/far separation is the scene's main volumetric cue.
- Ring and line shaders derive a front/back term from view-space depth, so the
  far half of each orbital plane is dimmer than the near half. Tube rings carry
  real thickness and a travelling energy head.
- The particle field is distributed across nested hollow shells with
  differential orbital shear and distance fog; a filled ball would project into
  a flat disc. The camera drifts on a slow orbit so parallax separates layers.
- Custom GLSL shaders handle plasma shading, fresnel shells, segmented rings
  and particle drift. No external textures or copied visual assets are used.
- Audio analyser values drive intensity, bass and mid uniforms. Phase changes
  drive palette, spin and intensity targets, interpolated per frame.
- `prefers-reduced-motion` forces the low tier, a slower core, a fixed camera
  and no pointer parallax.
- The quality tier caps particle/dust/link counts, shell detail, ring segments,
  DPR and antialias. Bloom-style glow is achieved with additive shaders and CSS
  to avoid the cost of a post-processing pass on integrated graphics.

## 8. State ownership

| State | Owner | Persistence |
| --- | --- | --- |
| Voice/session phase, connection, capabilities | `uiStore` | memory |
| Settings (voice, persona, language, quality, accent, devices, volume) | `settingsStore` | `localStorage` |
| Transcript | `conversationStore` | `sessionStorage` |
| Memory notes | `memoryStore` | `localStorage`, explicit |
| Access code | `api` | `sessionStorage`, current tab only |
| Session token | hook / `LiveClient` refs | memory only |

Every store is disposable. `useVoiceSession` owns cleanup: sockets, timers,
AudioContext nodes, MediaStream tracks, pending fetches and queued audio.

## 9. Failure modes

| Failure | Behaviour |
| --- | --- |
| Backend unreachable | HUD stays usable; typed send and mic show actionable errors; health badge shows **OFFLINE**. |
| Primary text model unavailable | The text stream retries on the configured fallback model before any text is emitted; a mid-stream failure is surfaced, never replayed. |
| Gemini key missing | Server reports `configured: false`; UI warns that voice is offline. |
| Access code rejected | Dialog returns with a clear message; the invalid code is cleared. |
| Microphone denied | Session start fails with a microphone-specific notice and retry action. |
| Upstream goAway | Transparent resume with the last resumption handle. |
| Repeated relay drops | Five bounded retries, then a fatal error with reconnect guidance. |
| Quota exhausted | Relay emits a non-retryable error; the UI returns to idle. |
| Tab closed mid-turn | Server drops the socket, aborts the upstream session and releases quotas. |

## 10. Deliberate non-features

- No fake waveform, fake usage counters or decorative buttons that do nothing.
- No in-browser key entry, no key persistence, no key in build output.
- No cloud-synced memory or transcripts.
- No audio recording or server-side media storage.
- No unverified model names: the configurable defaults are the models that were
  exercised against the real API.
