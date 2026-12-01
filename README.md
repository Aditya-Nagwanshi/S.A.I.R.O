# S.A.I.R.O.

**Sentient Artificial Intelligence for Reasoning & Operations** — a cinematic,
Gemini-powered realtime voice assistant with a holographic energy-core interface.

S.A.I.R.O. speaks Hindi, English and Hinglish through Gemini Live's native
speech-to-speech channel. It listens, thinks and answers with a composed,
dry-witted command-AI personality — no canned replies, no scripted dialogue.
The Gemini API key never leaves the server.

![status](https://img.shields.io/badge/status-verified-00E5FF)
![node](https://img.shields.io/badge/node-%3E%3D20.19-00E5FF)
![license](https://img.shields.io/badge/license-MIT-00E5FF)

---

## Highlights

- **Native realtime voice** — Gemini Live streams audio in both directions
  (16 kHz PCM16 uplink, 24 kHz PCM16 downlink). No STT→LLM→TTS stitching.
- **Hindi · English · Hinglish** — automatic language detection plus explicit
  `en-IN`, `hi-IN` and mixed-language modes, including Devanagari transcripts.
  Hindi sessions pin `languageCode=hi-IN` for an Indian accent, and Indian names
  are pronounced naturally rather than anglicised.
- **Operator identity** — S.A.I.R.O. knows its creator and operator, **Aditya**
  of Darbhanga, Bihar, and addresses the operator by name. Answers are generated
  from the server-side operator profile, not from canned strings.
- **Cinematic 3D core** — an original procedural holographic structure built
  from particles, network links, concentric rings, shells, arcs, energy waves
  and depth layers. It reacts to live microphone and playback levels and morphs
  through `IDLE → LISTENING → THINKING → SPEAKING → ERROR/RECONNECTING`.
- **Barge-in** — speaking over S.A.I.R.O. interrupts playback, flushes the audio
  queue and returns the session to listening.
- **Secure relay** — the browser holds only an HMAC-signed, short-lived session
  token. Gemini credentials, quotas, prompt construction and validation stay on
  the server.
- **User-controlled memory** — explicit, reviewable and deletable notes stored
  locally; injected as untrusted context at the start of a session.
- **Typed fallback** — when voice is unavailable, chat continues over SSE, with
  optional server-side TTS narration.
- **Adaptive performance** — automatic quality tiers, capped DPR and particle
  budgets, reduced-motion support and full resource cleanup for integrated GPUs.

---

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser (React + Three.js)"]
    HUD["Holographic HUD<br/>React 19 · R3F · Framer Motion"]
    MIC["AudioEngine<br/>mic 16 kHz PCM16<br/>playback 24 kHz"]
    LIVE["LiveClient<br/>WebSocket + heartbeat"]
    API["API client<br/>session · chat SSE · TTS"]
  end

  subgraph Server["Node.js relay (trusted)"]
    EX["Express API<br/> Helmet · CORS · rate limits"]
    AUTH["HMAC session issuer<br/>quota registry"]
    WS["WS relay /ws/live<br/>transcripts · interruption"]
    GS["Gemini service<br/>prompt builder · validation"]
  end

  subgraph Google["Google Gemini"]
    GL["Live API<br/>gemini-3.8-live"]
    GT["Text API<br/>gemini-3.8-flash"]
    TT["TTS API<br/>gemini-3.8-flash-tts"]
  end

  MIC --> LIVE
  LIVE <-->|"PCM16 frames + JSON events"| WS
  HUD <--> LIVE
  API -->|"POST /api/session"| EX
  EX --> AUTH
  WS --> GS
  GS <-->|"native audio"| GL
  API -->|"SSE /api/chat"| EX
  EX --> GS
  GS <--> GT
  API -->|"/api/tts"| EX
  GS <--> TT
  AUTH -.->|"token only"| Browser
```

The browser never talks to Google directly. Every voice frame, transcript and
control message crosses the authenticated relay, which applies origin checks,
session quotas and bounded reconnection.

Deeper notes: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) ·
Deployment: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)

---

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, TypeScript, Vite 8, Tailwind CSS 4 |
| 3D | Three.js 0.187, React Three Fiber 9, drei 10, custom GLSL |
| Motion / UI | Framer Motion, Lucide, custom CSS design system |
| State | Zustand with explicit persistence boundaries |
| Audio | Web Audio API, AudioWorklets, PCM16 resampling, analysers, VAD |
| Backend | Node.js, Express 5, `ws`, Zod 4, Helmet, express-rate-limit |
| AI | `@google/genai` — Gemini Live, Gemini text streaming, Gemini TTS |
| Testing | Vitest, React Testing Library, Supertest, Playwright |

---

## Quick start

### Prerequisites

- Node.js **≥ 20.19** and npm ≥ 10
- A Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey)
- A Chromium-based browser (Chrome/Edge) or Safari 16.4+ for voice
- Microphone access over **HTTPS or localhost**

### 1. Install

```bash
npm install
```

### 2. Configure the backend

```bash
# macOS / Linux
cp backend/.env.example backend/.env

# Windows PowerShell
Copy-Item backend/.env.example backend/.env
```

Edit `backend/.env`:

```dotenv
GEMINI_API_KEY=your_server_side_key
SESSION_SECRET=<48-byte random hex>
```

Generate the secret without leaving the terminal history:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

`ACCESS_CODE` is optional locally. Set it before exposing the app publicly.

### 3. Run

```bash
npm run dev
```

- Frontend: <http://localhost:5173>
- Backend: <http://localhost:8787>
- Health: <http://localhost:8787/api/health>

Click **ENGAGE UPLINK**, grant microphone access and speak. Typed directives
work without a microphone.

### Deploy free on Render

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Aditya-Nagwanshi/S.A.I.R.O)

The included `render.yaml` runs the frontend and the Node relay as a single free
web service. During setup, enter your `GEMINI_API_KEY` and an `ACCESS_CODE`.
Render generates the session secret, serves the app over HTTPS and derives CORS
from its own URL. Free instances sleep after 15 minutes idle, so the first visit
after a quiet period takes roughly 30–60 seconds to wake. Hosting is free;
Gemini usage remains subject to your Google AI Studio quota. Full steps:
[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md#render-blueprint-free).

---

## Configuration

Server configuration lives in `backend/.env` (see
[`backend/.env.example`](backend/.env.example) for the full annotated list).

| Variable | Default | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | — | **Required.** Server-side Gemini key. Never exposed. |
| `GEMINI_LIVE_MODEL` | `gemini-3.8-live` | Native-audio Live model. |
| `GEMINI_TEXT_MODEL` | `gemini-3.8-flash` | Typed fallback / chat model. |
| `GEMINI_TEXT_FALLBACK_MODEL` | `gemini-3.5-flash` | Used only if the primary text model is unavailable or stalls before emitting text. |
| `GEMINI_TTS_MODEL` | `gemini-3.8-flash-tts` | Optional typed-reply narration. |
| `DEFAULT_VOICE` | `Charon` | Default prebuilt voice. |
| `SESSION_SECRET` | ephemeral in dev | HMAC signing secret. Required in production. |
| `ACCESS_CODE` | empty | Shared clearance code for public deployments. |
| `CORS_ORIGINS` | localhost 5173 | Explicit allowed browser origins. |
| `SESSION_MAX_SECONDS` | `900` | Hard per-session duration cap. |
| `SESSION_MAX_TURNS` | `60` | Turn cap. |
| `SESSION_MAX_REQUESTS` | `220` | Relay request cap. |
| `ENABLE_TTS` | `true` | Enables `/api/tts` and voice previews. |
| `SERVE_FRONTEND` | `false` | Serve `frontend/dist` from Express. |
| `PORT` / `HOST` | `8787` / `0.0.0.0` | Listen address. |
| `TRUST_PROXY` | `1` | Set to the reverse-proxy hop count. |

Frontend overrides are optional: copy [`frontend/.env.example`](frontend/.env.example)
to `frontend/.env.local` for `VITE_API_BASE_URL` or a sub-path deployment.

The Live model is configurable because model availability can differ by account
and region. `gemini-3.8-live` was verified end-to-end for English and Hindi
speech-to-speech, including session resumption. Run `npm run test:live` to
re-verify with your own credentials (this calls the real API and is not part of
`npm run verify`).

---

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Backend + frontend with hot reload. |
| `npm run build` | Type-check and build both workspaces. |
| `npm start` | Start the compiled backend. |
| `npm run verify` | Typecheck → lint → unit tests → build → security scan. |
| `npm test` | Backend + frontend unit/component tests. |
| `npm run test:e2e` | Playwright UI tests with a fully mocked network. |
| `npm run test:live` | Real Gemini Live smoke test (uses API quota). |
| `npm run security:scan` | Verify no secrets reach `frontend/dist`. |

Playwright downloads its browser into a project-local folder:

```bash
# PowerShell
$env:PLAYWRIGHT_BROWSERS_PATH='D:\SIRO-A.I\playwright-browsers'
npx playwright install chromium
npm run test:e2e
```

---

## Security model

- **Server-only credentials.** `GEMINI_API_KEY` is read by the backend, never
  sent to the browser, bundled, logged, persisted in `localStorage` or returned
  in an API response.
- **Short-lived tokens.** `/api/session` issues an HMAC-signed token with a
  session id, expiry and settings hash. Tokens are revocable and bound to the
  configured TTL.
- **Quotas.** In-memory per-session and per-IP limits cap sessions, duration,
  turns, relay requests and audio bytes. Sessions expire and are garbage
  collected.
- **Transport hardening.** Helmet headers, explicit CORS allow-lists, WebSocket
  origin checks, JSON body limits, message-size limits, Zod validation and
  bounded reconnects.
- **Optional access gate.** A shared `ACCESS_CODE` keeps casual visitors out of
  your Gemini quota. It is checked by the relay and kept only in
  `sessionStorage` for the current tab.
- **Release scan.** `npm run security:scan` inspects the production bundle for
  the real key, session secret and access code, plus Gemini-style key patterns
  and forbidden frontend environment variables.
- **No recording.** Audio is streamed, never written to disk. Persistent memory
  is user-authored text, stored locally and deletable from Settings.

For public hosting, use HTTPS, set `ACCESS_CODE`, restrict `CORS_ORIGINS`, set a
strong `SESSION_SECRET`, and keep `TRUST_PROXY` aligned with your proxy.

---

## Testing

| Suite | Coverage |
| --- | --- |
| Backend (Vitest + Supertest) | Crypto, prompts, quotas, access control, HTTP API/security, WS relay, transcripts, interruption, malformed frames, origin/auth failures. |
| Frontend (Vitest + RTL) | Formatting, quality tiers, settings/memory/conversation stores, access-dialog behaviour. |
| E2E (Playwright) | Boot/HUD, configuration drawer, clearance gate; desktop and mobile viewports with mocked `/api/*`. |
| Live smoke (manual) | Real Gemini Live English + Hindi speech-to-speech, session resumption. |

`npm run verify` is the release gate. Real voice behaviour and subjective visual
quality still require a manual browser pass — see
[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md#post-deployment-verification).

---

## Project structure

```text
SIRO-A.I/
├─ backend/
│  ├─ src/
│  │  ├─ config/        environment, voices, personas
│  │  ├─ controllers/   health, session, chat/TTS
│  │  ├─ middleware/    security, errors
│  │  ├─ services/      Gemini, Live relay, session store, prompts
│  │  ├─ websocket/     authenticated Live socket
│  │  └─ utils/         crypto, logging, errors
│  ├─ tests/            API, security, WS and live smoke tests
│  └─ .env.example
├─ frontend/
│  ├─ src/
│  │  ├─ components/    HUD, core scene, settings, transcript
│  │  ├─ hooks/         voice session, clock
│  │  ├─ services/      API, audio engine, Live client
│  │  ├─ stores/        Zustand stores
│  │  ├─ types/         protocol mirror and UI types
│  │  └─ utils/
│  ├─ e2e/              Playwright specs
│  └─ .env.example
├─ docs/                architecture and deployment
├─ scripts/             security scan
├─ LICENSE
└─ README.md
```

---

## Known limits

- Native-audio Live models require a supported browser, a secure context and an
  account/region with access to the configured model.
- Safari's audio-device enumeration is limited; system default output is used.
- Public deployments must provide their own TLS termination and process
  supervision. Nothing here pretends to configure cloud infrastructure.
- Memory and transcripts are intentionally local to the browser. They do not
  sync across devices.

Original interface, shaders and assets. No copied visual assets.

## License

[MIT](LICENSE)
