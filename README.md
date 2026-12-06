# Lumina — Academic Copilot

Lumina is a Next.js 16 + React 19 academic productivity app with a context-aware AI copilot, deterministic attendance math, atomic JSON-backed storage seeded from sample datasets, and local keyword-hash retrieval over uploaded notes and PDFs.

## Quick start

1. Copy `.env.example` to `.env.local` and configure optional provider/security variables:

```bash
# Optional cloud LLM (falls back to offline deterministic/retrieval responses if omitted)
AI_PROVIDER=anthropic
AI_API_KEY=your_key_here
AI_MODEL=claude-sonnet-4-6

# Pure-JS local keyword-hash retrieval by default (zero external ML downloads)
EMBEDDING_PROVIDER=local

# Required outside development when AI_API_KEY is set or when calling POST /api/reset
LUMINA_API_SECRET=
LUMINA_ADMIN_SECRET=
LUMINA_BASIC_AUTH=
```

2. Install and run with `pnpm`:

```bash
pnpm install
pnpm dev
```

3. Open `/rag` for the AI copilot, `/hub` for the collaborative workspace, or `/` for the dashboard.

## Verification & CI checks

```bash
pnpm run lint
pnpm exec tsc --noEmit
pnpm test
pnpm run build
```

## Architecture

| Layer | Location | Purpose |
|---|---|---|
| Storage | `server/db.ts`, `data/*.sample.json` | Atomic JSON persistence (live `data/*.json` gitignored, seeded from `*.sample.json`) |
| Provider | `lib/ai/provider.ts` | Anthropic / OpenAI / Ollama abstraction |
| Context | `lib/ai/context.ts` | Intent-scoped academic context loading |
| Tools | `lib/ai/tools/*` | Deterministic attendance math & task ranking |
| RAG | `lib/ai/rag/*` | Chunking, pure-JS keyword-hash (or OpenAI/Ollama) vectors, prompt-injection guard |
| Orchestrator | `lib/ai/orchestrator.ts` | Keyword/regex intent routing + deterministic tools + LLM explanation |
| Offline Workers | `public/workers/` | Bundled `pdf.worker.min.mjs` & Tesseract.js WASM/language assets (no runtime CDN fetch) |
| Sync & Collab | `app/api/sync/*`, `app/api/collaboration/route.ts` | SSRF-guarded Moodle `.ics` sync, manual email scan, HTTP-synced Hub with optimistic concurrency |
| Security | `lib/security/safe-fetch.ts`, `lib/security/api-auth.ts` | HTTPS-only/private-IP SSRF protection, rate limiting, reset/chat auth guards |

## Deliberate tradeoffs

### Keyword-hash retrieval vs. semantic embeddings (`EMBEDDING_PROVIDER=local`)

By default (`EMBEDDING_PROVIDER=local`), `lib/ai/rag/embeddings.ts` uses pure-JS 256-bucket FNV-1a word + character 3/4-gram hashing (`embedKeywordHash`) persisted in `data/vectors.json`.

- **Why:** Fast, deterministic, zero native/WASM ML dependencies, works offline without model downloads.
- **Limitation:** Matches lexical and morphological/stem overlap, not zero-overlap synonyms. Switch `EMBEDDING_PROVIDER=openai` (with `EMBEDDING_API_KEY`) or `EMBEDDING_PROVIDER=ollama` for true semantic embeddings.

### JSON-file storage & HTTP polling

- Live state lives in `data/*.json` (ignored by git, auto-seeded from `data/*.sample.json`, written atomically via temp-file rename in `server/db.ts`).
- `app/api/collaboration/route.ts` uses per-board optimistic concurrency (`whiteboardVersion`, `pasteboardVersion`, `409 Conflict` handling, and idempotent `mutationId` receipts) over HTTP JSON rather than WebSockets.
- **Known limitation:** Do not deploy flat-file `data/*.json` storage to read-only serverless filesystems or multi-tenant production without moving to a database with per-user scoping.

### Attendance math & security controls

- All attendance projections live in `lib/ai/tools/attendance.ts` and are covered by Vitest unit tests.
- `POST /api/sync/moodle` enforces HTTPS-only public DNS/IP checks (`fetchSafeText`) with explicit error responses (no silent fallback to sample feeds).
- `POST /api/ai/chat` enforces prompt bounds and fixed-window IP rate limiting (`429` + `Retry-After`), plus shared secret or Basic Auth outside development when `AI_API_KEY` is configured.
- `POST /api/reset` requires a `RESET_LUMINA_DATA` confirmation token and admin secret / Basic Auth outside development.
