# Lumina — Academic Workspace

Lumina is a Next.js 16 + React 19 local-first student academic workspace with attendance tracking, task Kanban, coursework calendar/stress monitoring, expense tracking, deep focus tracking, an HTTP-synced discussion hub, and an AI study copilot backed by local keyword-hash retrieval (or optional OpenAI/Anthropic/Ollama providers).

## Quick start (Development)

1. Copy `.env.example` to `.env.local` and configure optional LLM/embedding variables:

```bash
cp .env.example .env.local
```

2. Install and run with `pnpm`:

```bash
pnpm install
pnpm dev
```

3. Open `/` for the dashboard, `/rag` for the AI copilot, `/hub` for the collaborative workspace, or `/notes` for local notes and PDFs.

---

## Self-Hosted Production Deployment

Lumina stores state as atomic JSON files (`server/db.ts`) inside `data/` (or `LUMINA_DATA_DIR`). It is designed for **single-node self-hosting** with persistent disk storage—do not deploy flat-file storage to stateless/read-only serverless filesystems.

### Production Authentication

Outside `NODE_ENV=development`, **all workspace, chat, and reset routes fail closed (`401`/`403`)** unless credentials are configured via environment variables:

- **Workspace & Chat access**: Set `LUMINA_API_SECRET` (passphrase) and/or `LUMINA_BASIC_AUTH=username:password`.
- **Reset privilege**: Set `LUMINA_ADMIN_SECRET` (or `LUMINA_BASIC_AUTH`) for `POST /api/reset`.
- **Browser Sign-In (`/login`)**: Unauthenticated page requests in `production`/`staging` are redirected by [proxy.ts](proxy.ts) to `/login`. Submitting valid credentials at `POST /api/auth/login` sets an HMAC-signed `HttpOnly`, `SameSite=Lax` cookie (`lumina_session`).
- **Headless / API Clients**: Send `x-lumina-secret: <secret>`, `Authorization: Bearer <secret>`, or `Authorization: Basic <base64>`.
- **Session Secret & HTTPS**: Optionally set `LUMINA_SESSION_SECRET` to sign cookies independently of passphrases. Set `LUMINA_TRUST_PROXY_HEADERS=true` when running behind an HTTPS-terminating reverse proxy (Caddy/Nginx/Cloudflare) so `Secure` cookies and proxy IP headers are respected accurately.

### Option A: Docker Compose (Recommended)

A multi-stage `Dockerfile` (`output: "standalone"`), `compose.yaml`, and `docker-entrypoint.sh` (seeds missing `*.sample.json` files into empty volumes) are included:

```bash
# 1. Configure LUMINA_API_SECRET / LUMINA_ADMIN_SECRET (and optional AI_* keys) in .env.local
cp .env.example .env.local

# 2. Build and start with a persistent /app/data volume
docker compose up -d --build
```

The container exposes port `3000`, mounts persistent storage at `lumina_data:/app/data`, and runs a healthcheck against `GET /api/health`.

### Option B: Standalone Node.js Server

```bash
pnpm install
pnpm run build
NODE_ENV=production pnpm start
```

---

## Verification & CI checks

```bash
pnpm run lint
pnpm exec next typegen
pnpm exec tsc --noEmit
pnpm test
pnpm run build
```

---

## Architecture

| Layer | Location | Purpose |
|---|---|---|
| Storage & Locks | `server/db.ts`, `server/collection-route.ts`, `data/*.sample.json` | Atomic JSON persistence with per-file promise locking (live `data/*.json` gitignored) |
| Sync | `server/sync-helper.ts`, `app/api/sync/*` | SSRF-guarded Moodle `.ics` sync, manual email scan, stress heatmap metrics |
| Collab Hub | `app/api/collaboration/route.ts`, `app/hub/page.tsx` | HTTP-synced chat, pasteboard, and logic-gate whiteboard with optimistic concurrency |
| Auth & Boundary | `proxy.ts`, `lib/security/session.ts`, `lib/security/api-auth.ts`, `app/login/page.tsx` | Signed HttpOnly session cookies, Bearer/Basic auth, CSRF/Origin checks, rate limiting, SSRF fetch guard |
| AI & RAG | `lib/ai/provider.ts`, `lib/ai/orchestrator.ts`, `lib/ai/rag/*` | Anthropic/OpenAI/Ollama client, intent routing, pure-JS keyword-hash (or OpenAI/Ollama) retrieval, delimiter guard |
| Tools & Focus | `lib/ai/tools/*`, `lib/focus/cognitive-debt.ts` | Deterministic 75% attendance/bunk math, task prioritization, focus cognitive-debt decay |
| Offline Workers | `public/workers/` | Bundled `pdf.worker.min.mjs` & Tesseract.js assets (zero runtime CDN fetches) |

## Deliberate tradeoffs

- **Keyword-hash retrieval (`EMBEDDING_PROVIDER=local`)**: Uses pure-JS 256-bucket FNV-1a word + character 3/4-gram hashing persisted in `data/vectors.json` for fast zero-download offline retrieval. Switch `EMBEDDING_PROVIDER=openai` (with `EMBEDDING_API_KEY`) or `EMBEDDING_PROVIDER=ollama` for semantic vector embeddings.
- **JSON files + HTTP polling**: Designed for local and single-container self-hosting via `withFileLock` and atomic temp-file renames, with `whiteboardVersion`/`pasteboardVersion` optimistic concurrency (`409 Conflict` handling) on `/hub`. Migrating to SQLite/Postgres + WebSockets is required for stateless multi-instance or multi-tenant cloud deployments.
