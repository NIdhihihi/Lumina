import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { indexNotes } from "./vector-store";
import { retrieveRelevantChunks } from "./retrieval";
import { runCopilot } from "@/lib/ai/orchestrator";
import type { Note } from "@/lib/types";

let tmpDir = "";

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "lumina-rag-test-"));
  vi.stubEnv("LUMINA_DATA_DIR", tmpDir);
  vi.stubEnv("EMBEDDING_PROVIDER", "local");
  vi.stubEnv("AI_API_KEY", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  if (tmpDir && fs.existsSync(tmpDir)) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

describe("Offline Second Brain Keyword-Hash Retrieval", () => {
  const testNotes: Note[] = [
    {
      id: "note-1",
      title: "Academic Policy Handbook",
      content: "Official college attendance rules.",
      attachments: [
        {
          name: "Handbook.pdf",
          approxPage: 12,
          textContent: "Section 4.2: All students must maintain a minimum attendance of 75 percent in each course.",
        },
      ],
    },
    {
      id: "note-2",
      title: "Theory of Computation",
      content: "Automata and formal languages.",
      attachments: [
        {
          name: "Automata.pdf",
          approxPage: 126,
          textContent: "The Pumping Lemma for regular languages states that any sufficiently long string can be pumped.",
        },
      ],
    },
  ];

  it("indexes notes with keyword-hash vectors and ranks matching chunks with page numbers first", async () => {
    const indexResult = await indexNotes(testNotes);
    expect(indexResult.indexed).toBeGreaterThan(0);

    const retrieval = await retrieveRelevantChunks("attendance 75 percent requirement", 2);
    expect(retrieval.chunks.length).toBeGreaterThan(0);
    expect(retrieval.chunks[0]?.noteId).toBe("note-1");
    expect(retrieval.chunks[0]?.score).toBeGreaterThan(0.2);
    const chunkWithPage = retrieval.chunks.find((c) => c.approxPage !== undefined);
    expect(chunkWithPage).toBeDefined();
    expect(chunkWithPage?.approxPage).toBe(12);
  });

  it("matches morphological stem overlap via character n-grams while scoring zero-overlap synonyms near zero", async () => {
    await indexNotes(testNotes);

    // Partial/morphological match ("attend" / "rule" overlap with "attendance" / "rules")
    const stemResult = await retrieveRelevantChunks("minimum attend rule student", 2);
    expect(stemResult.chunks.length).toBeGreaterThan(0);
    expect(stemResult.chunks[0]?.noteId).toBe("note-1");
    expect(stemResult.chunks[0]?.score).toBeGreaterThan(0.2);

    // Zero-token-overlap paraphrase ("absent bunking" vs "minimum attendance 75 percent")
    // Keyword-hash retrieval relies on lexical & character 3/4-gram overlap, not semantic embeddings.
    const synonymResult = await retrieveRelevantChunks("absent bunking", 2);
    expect(synonymResult.chunks[0]?.score ?? 0).toBeLessThan(0.15);
  });

  it("runs offline copilot and returns offline shield response without cloud AI", async () => {
    await indexNotes(testNotes);

    const res = await runCopilot("What is the pumping lemma for regular languages?");
    expect(res.aiUnavailable).toBe(false);
    expect(res.response).toContain("Offline Second Brain");
    expect(res.sources.length).toBeGreaterThan(0);
  });
});
