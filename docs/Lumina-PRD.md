# Lumina — Academic Copilot Architecture & Engineering Spec

> Updated to match the current implementation on Next.js 16 (App Router) and React 19.

## 1. Stack & Tooling

- **Framework:** Next.js 16.4.6 (App Router, Turbopack), React 19, TypeScript 5 (`ignoreBuildErrors: false`)
- **Package Manager:** `pnpm` (`pnpm-lock.yaml`)
- **UI & State:** Tailwind CSS 4, Radix UI primitives (`components/ui/`), Lucide icons, Recharts, Zustand (`hooks/use-lumina-store.ts`)
- **Offline Document Processing:** Bundled local `pdfjs-dist` worker (`/workers/pdf.worker.min.mjs`) and `tesseract.js` WASM + `eng.traineddata.gz` (`/workers/tesseract/`)
- **Testing & Quality:** Vitest (`pnpm test`), ESLint 9 with `eslint-config-next` (`pnpm run lint`), TypeScript (`pnpm exec tsc --noEmit`)

## 2. Persistence (`server/db.ts` & `data/`)

- Clean initial datasets are committed as `data/*.sample.json`.
- Live runtime files (`data/*.json`) are gitignored; `readJSON()` automatically falls back to `data/<name>.sample.json` if `<name>.json` has not been written yet.
- `writeJSON()` performs atomic temp-file writes + rename (`fs.renameSync`) and honors `LUMINA_DATA_DIR` for isolated Vitest test directories.
- **Scope note:** Storage is single-workspace flat JSON (not multi-tenant database storage).

## 3. Domain Model (`lib/types.ts`)

Core typed entities shared across API routes, Zustand store, and UI:
- `Subject` (`attendance.json`)
- `ClassSession` (`timetable.json`)
- `Exam` (`exams.json`)
- `Task` (`tasks.json`)
- `Expense` (`expenses.json`)
- `Note` / `NoteAttachment` (`notes.json`)
- `VectorRecord` (`vectors.json`)
- `ChatMessage`, `StudyPlanOutput`, `TaskPriorityOutput`, `SourceCitation` (`chat-history.json`)

## 4. AI Copilot & RAG Pipeline

- **Provider layer (`lib/ai/provider.ts`):** Unified `generateCompletion` supporting Anthropic, OpenAI, and Ollama, returning typed availability states instead of raw upstream errors.
- **Intent routing (`lib/ai/intent.ts` & `lib/ai/orchestrator.ts`):** Rule-based intent classification (`attendance`, `document`, `study_plan`, `task_priority`, `general`).
- **Deterministic attendance math (`lib/ai/tools/attendance.ts`):** `currentAttendancePercent`, `projectedAttendance`, `classesCanMiss`, `classesNeededToReachTarget`, and `attendanceRiskLevel`.
- **Retrieval (`lib/ai/rag/`):**
  - Default `EMBEDDING_PROVIDER=local` runs pure-JS 256-dim FNV-1a word + character 3/4-gram keyword-hash vectors (`embedKeywordHash`).
  - Optional `openai` / `ollama` providers supply true semantic embeddings.
  - Prompt-injection patterns are filtered in `lib/ai/rag/guard.ts`, with retrieved snippets wrapped in `<<<RETRIEVED_DOCUMENT_CONTENT>>>`.

## 5. Sync, Collaboration & Security

- **Moodle & Deadline Sync (`app/api/sync/moodle/route.ts`, `app/api/sync/gmail-calendar/route.ts`):**
  - `fetchSafeText` (`lib/security/safe-fetch.ts`) enforces HTTPS, rejects localhost/private/link-local/metadata IPs (IPv4 & IPv6), protects against DNS rebinding, and caps redirects/timeouts/response sizes.
  - Sync failures return explicit HTTP errors rather than silently substituting sample deadlines; demo feeds are clearly labeled in the UI.
  - Gmail/Calendar tab represents manual email/deadline scanning and Moodle `.ics` import (not live Google OAuth).
- **Group Discussion Hub (`app/api/collaboration/route.ts`, `app/hub/page.tsx`):**
  - Zod-validated schemas (`chatMessagePayloadSchema`, `gateNodeSchema`, `pasteboardSnippetSchema`).
  - Per-board optimistic concurrency (`whiteboardVersion`, `pasteboardVersion`) returning `409 Conflict` on stale writes, atomic pin announcements, and idempotent `mutationId` receipts (`recentMutations`).
- **Endpoint Protection (`lib/security/api-auth.ts`):**
  - `POST /api/ai/chat`: fixed-window per-IP rate limiting + secret/Basic auth outside development when `AI_API_KEY` is configured.
  - `POST /api/reset`: requires `RESET_LUMINA_DATA` confirmation token and admin auth outside development.
