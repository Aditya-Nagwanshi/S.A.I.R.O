# Deployment guide

S.A.I.R.O. ships as two workspaces: a static frontend and a Node.js relay. You
can serve them from one origin (recommended) or split the frontend onto a CDN.

## 1. Build once, deploy twice

```bash
npm ci
npm run build
```

Outputs:

- `frontend/dist/` — static HTML/CSS/JS, including the lazy 3D chunk.
- `backend/dist/` — compiled Node.js server.

`npm run build` type-checks both workspaces. Do not deploy `npm run dev`.

## 2. Required production environment

Create `backend/.env` on the server from `backend/.env.example`:

```dotenv
NODE_ENV=production
PORT=8787
HOST=0.0.0.0
TRUST_PROXY=1

GEMINI_API_KEY=<server-side key>
GEMINI_LIVE_MODEL=gemini-3.8-live
GEMINI_TEXT_MODEL=gemini-3.8-flash
GEMINI_TEXT_FALLBACK_MODEL=gemini-3.5-flash
GEMINI_TTS_MODEL=gemini-3.8-flash-tts
DEFAULT_VOICE=Charon

SESSION_SECRET=<48+ random bytes, hex>
ACCESS_CODE=<strong shared code>
CORS_ORIGINS=https://your-app.example.com

ENABLE_TTS=true
SERVE_FRONTEND=true
FRONTEND_DIST=../frontend/dist
```

Production validation refuses to start when:

- `GEMINI_API_KEY` is missing,
- `SESSION_SECRET` is missing or shorter than 32 characters,
- `CORS_ORIGINS` contains a wildcard.

Generate the session secret on the server:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Never commit `backend/.env`. The repository ignores `.env` and `.env.*` while
keeping `.env.example` tracked.

## 3. Option A — single origin (recommended)

With `SERVE_FRONTEND=true`, Express serves `frontend/dist` and handles SPA
fallback routes alongside `/api` and `/ws`.

```bash
NODE_ENV=production npm start
```

Check:

```bash
curl -fsS http://127.0.0.1:8787/api/health
```

`CORS_ORIGINS` must include the public HTTPS origin because the WebSocket relay
checks the browser `Origin` header even for same-origin traffic.

Terminate TLS at a reverse proxy or platform edge. Browsers only grant
microphone access in a secure context (`https://` or `localhost`).

### Render blueprint (free)

`render.yaml` deploys the whole app as one free Render web service:

1. Render dashboard → **New +** → **Blueprint**.
2. Connect `Aditya-Nagwanshi/S.A.I.R.O` and apply the detected service.
3. When prompted, paste `GEMINI_API_KEY` (server-side only) and choose an
   `ACCESS_CODE` for the clearance dialog. Leave the access code empty only if
   you accept that anyone with the URL can use your Gemini quota.
4. Wait for the build, then open `https://<service>.onrender.com`.

The blueprint sets `NODE_ENV=production`, `SERVE_FRONTEND=true`, `TRUST_PROXY=1`,
generates `SESSION_SECRET`, and builds both workspaces. `RENDER_EXTERNAL_URL` is
trusted automatically, so CORS and the WebSocket origin check accept the
generated onrender.com URL without hardcoding it. If you attach a custom domain,
add it to `CORS_ORIGINS` in the Render dashboard.

Free-plan behaviour:

- The service sleeps after 15 minutes without traffic. The next visit pays a
  cold start of roughly 30–60 seconds, then voice and typing behave normally.
- 512 MB RAM and a shared CPU are enough for this relay; the 3D work happens in
  the visitor's browser.
- No persistent disk. Sessions and transcripts are in memory and are cleared by
  a restart or sleep; this app intentionally stores no recordings.
- Hosting is free, but Gemini API calls still count against your Google AI
  Studio quota or billing. The app's own rate limits and `ACCESS_CODE` protect
  that quota from casual visitors.

### Nginx example

```nginx
server {
  listen 443 ssl http2;
  server_name your-app.example.com;

  ssl_certificate     /etc/letsencrypt/live/your-app.example.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/your-app.example.com/privkey.pem;

  client_max_body_size 64k;

  location / {
    proxy_pass http://127.0.0.1:8787;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;

    # Required for the /ws/live relay
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 3600s;
    proxy_send_timeout 3600s;
    proxy_buffering off;
  }
}
```

Set `TRUST_PROXY=1` for one proxy hop. Increase it only for additional trusted
hops.

## 4. Option B — split origins

Build the frontend against the public API origin:

```bash
# macOS / Linux
VITE_API_BASE_URL=https://api.example.com npm run build -w frontend

# PowerShell
$env:VITE_API_BASE_URL='https://api.example.com'; npm run build -w frontend
```

Serve `frontend/dist` from your static host. The WebSocket URL is derived from
the same base, so `https://api.example.com` yields `wss://api.example.com/ws/live`.

> **GitHub Pages and other static-only hosts** can serve the frontend but cannot
> run the Node relay, WebSocket upgrade or Gemini credential. If you publish to
> Pages, deploy the backend separately (Render, Fly.io, Railway, a VPS or any
> container platform) and build with `VITE_API_BASE_URL` pointing at it. For a
> sub-path such as `https://user.github.io/SAIRO/`, also set
> `VITE_BASE_PATH=/SAIRO/` at build time. The simplest production setup remains
> Option A: one Node service that serves both the built frontend and `/api`.

Backend settings:

```dotenv
SERVE_FRONTEND=false
CORS_ORIGINS=https://your-app.example.com
```

Both origins must be HTTPS. Mixed content blocks microphone capture and
WebSocket upgrades.

## 5. Process supervision and scaling

Run the backend under a supervisor (systemd, PM2, a container platform, or your
PaaS process manager) and restart on failure.

```ini
# /etc/systemd/system/sairo.service
[Unit]
Description=S.A.I.R.O. relay
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/sairo/backend
EnvironmentFile=/opt/sairo/backend/.env
ExecStart=/usr/bin/node dist/server.js
Restart=always
RestartSec=3
User=sairo

[Install]
WantedBy=multi-user.target
```

**Single instance only by default.** Session tokens, quota counters and
resumption state live in memory. Horizontal scaling would require a shared
session/quota store and sticky WebSocket routing; neither is included. Do not
run multiple replicas behind a round-robin load balancer expecting shared
state.

The server handles `SIGINT`/`SIGTERM` with a graceful shutdown and a 10-second
force-exit guard. Configure your platform's stop grace period above that.

## 6. CI

```bash
npm ci
npm run verify
```

`verify` runs typecheck, ESLint, backend + frontend unit tests, both production
builds and the security scan. The scan fails if the real Gemini key, session
secret or access code appears in `frontend/dist`, or if a Gemini-style key is
hard-coded in source.

Playwright is a separate job because it needs a browser:

```bash
npx playwright install --with-deps chromium
npm run test:e2e
```

E2E tests mock `/api/*` and never call Gemini, so they are safe and deterministic
in CI. Keep `PLAYWRIGHT_BROWSERS_PATH` inside the workspace if your CI forbids
writes outside the checkout.

Real Live verification is manual and quota-consuming:

```bash
npm run test:live
```

## 7. Post-deployment verification

1. `GET /api/health` returns `status: ok` and `gemini.configured: true`.
2. The browser loads over HTTPS with a valid certificate; no mixed-content
   warnings in the console.
3. The **SECURE** badge is visible and the status strip leaves **CHECK**.
4. `ACCESS_CODE` is requested when configured; a wrong code is rejected and a
   correct code opens the session.
5. Microphone permission prompt appears; **ENGAGE UPLINK** reaches
   **LISTENING**.
6. English speech produces a spoken reply and a transcript.
7. Hindi speech (`hi-IN`) produces a spoken reply; the transcript may be in
   Devanagari.
8. Hinglish mode handles mixed input without switching languages awkwardly.
9. Speaking over playback interrupts the model and the phase returns to
   listening.
10. Typed directives stream into the transcript; optional TTS narration plays
    when enabled.
11. Settings changes (voice, persona, language, quality, accent, volume,
    devices) take effect and survive a reload.
12. Memory notes appear after reload, are injected into the next session and can
    be deleted.
13. Mobile layout: dock, transcript and settings remain usable; the core scales.
14. Reduced motion disables parallax and lowers scene cost.
15. No Gemini key, session secret or access code appears in DevTools network
    responses, `localStorage`, `sessionStorage` (other than the intentional
    access code) or the loaded JS chunks.

## 8. Operations

- **Quotas:** `SESSION_MAX_SECONDS`, `SESSION_MAX_TURNS`, `SESSION_MAX_REQUESTS`
  and `SESSION_MAX_AUDIO_BYTES` bound usage. Tune them to your Gemini budget.
- **Access control:** a shared `ACCESS_CODE` is the only built-in gate. Put SSO
  or an identity-aware proxy in front for per-user control.
- **Logging:** structured JSON logs redact sensitive headers and never print the
  API key. Set `LOG_LEVEL=info` in production; use `debug` only temporarily.
- **Secrets rotation:** rotate `SESSION_SECRET` to invalidate all outstanding
  tokens. Rotate `GEMINI_API_KEY` at the provider, then restart the process.
- **Health checks:** use `/api/health` for liveness. It never calls Gemini.
  `/api/health/gemini` performs a configured probe and is rate-limited.
- **Rollback:** keep the previous `backend/dist` and `frontend/dist`; redeploy
  both together because protocol and capabilities are versioned as a pair.

## 9. Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `RELAY UNREACHABLE` | Backend down, wrong `VITE_API_BASE_URL`, CORS/origin mismatch | Check `/api/health`, browser console and `CORS_ORIGINS`. |
| Mic prompt never appears | Insecure context | Serve over HTTPS or `localhost`. |
| Voice connects then closes | Model unavailable for the account/region | Set `GEMINI_LIVE_MODEL` to a Live model available to you, restart, re-run `npm run test:live`. |
| WebSocket 401 | Missing/expired token or wrong session secret after restart | Reload; confirm `SESSION_SECRET` is stable across restarts. |
| 403 on WebSocket | Origin not in `CORS_ORIGINS` | Add the exact scheme + host + port. |
| `Failed to load worklet module script: blob:…` | Old build that registered AudioWorklets from `URL.createObjectURL` while the CSP is `script-src 'self'` | Redeploy the current build; worklets are now served from `/worklets/sairo-audio.js`. Confirm with `curl -I https://<host>/worklets/sairo-audio.js`. |
| TTS unavailable | `ENABLE_TTS=false`, quota, or TTS model access | Check capabilities in `/api/health`; typed replies still stream. |
| `SESSION_SECRET must be set` at boot | Production without a secret | Generate one and restart. |
| E2E fails to start server | Playwright browser missing or port 4173 busy | Install Chromium; stop the conflicting preview. |

## 10. What is not automated

- Real Gemini speech-to-speech quality and latency.
- Microphone permission UX per browser.
- Subjective visual composition and GPU smoothness on target hardware.
- Cloud TLS, DNS, process supervision and secret storage.
- Per-user authentication/authorisation (only a shared access code exists).

These require an operator pass with the checklist above.
