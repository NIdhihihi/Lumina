import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateCompletion } from "./provider";
import { runCopilot } from "./orchestrator";
import { writeJSON } from "@/server/db";

let tmpDir = "";

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "lumina-ai-provider-test-"));
  vi.stubEnv("LUMINA_DATA_DIR", tmpDir);
  vi.stubEnv("EMBEDDING_PROVIDER", "local");
  vi.stubEnv("AI_API_KEY", "");
  vi.stubEnv("AI_PROVIDER", "anthropic");
  vi.stubEnv("AI_MODEL", "");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  if (tmpDir && fs.existsSync(tmpDir)) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

describe("AI Provider & Orchestrator Integration", () => {
  it("handles missing keys, unsupported providers, and provider HTTP failures cleanly", async () => {
    const missingKey = await generateCompletion([{ role: "user", content: "Hello" }]);
    expect(missingKey).toMatchObject({ ok: false, code: "MISSING_KEY" });

    vi.stubEnv("AI_PROVIDER", "unknown-provider");
    const unsupported = await generateCompletion([{ role: "user", content: "Hello" }]);
    expect(unsupported).toMatchObject({ ok: false, code: "UNSUPPORTED" });

    vi.stubEnv("AI_PROVIDER", "openai");
    vi.stubEnv("AI_API_KEY", "sk-secret-key");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("upstream failure", { status: 502 }))
    );

    const failed = await generateCompletion([{ role: "user", content: "Hello" }]);
    expect(failed.ok).toBe(false);
    if (!failed.ok) {
      expect(failed.code).toBe("PROVIDER_ERROR");
      expect(failed.error).toContain("502");
      expect(failed.error).not.toContain("sk-secret-key");
    }
  });

  it("formats Anthropic, OpenAI, and Ollama requests accurately", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    // Anthropic
    vi.stubEnv("AI_PROVIDER", "anthropic");
    vi.stubEnv("AI_API_KEY", "ant-key");
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ content: [{ text: "Hello from Claude" }] }), { status: 200 })
    );
    const antRes = await generateCompletion([
      { role: "system", content: "System rule" },
      { role: "user", content: "Explain DFA" },
    ]);
    expect(antRes).toEqual({ ok: true, content: "Hello from Claude" });
    const [antUrl, antInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(antUrl).toBe("https://api.anthropic.com/v1/messages");
    expect((antInit.headers as Record<string, string>)["x-api-key"]).toBe("ant-key");
    const antBody = JSON.parse(String(antInit.body)) as { system: string; messages: unknown[] };
    expect(antBody.system).toBe("System rule");
    expect(antBody.messages).toHaveLength(1);

    // OpenAI
    vi.stubEnv("AI_PROVIDER", "openai");
    vi.stubEnv("AI_API_KEY", "oa-key");
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ choices: [{ message: { content: "Hello from GPT" } }] }), {
        status: 200,
      })
    );
    const oaRes = await generateCompletion([{ role: "user", content: "Hi" }]);
    expect(oaRes).toEqual({ ok: true, content: "Hello from GPT" });
    const [oaUrl, oaInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(oaUrl).toBe("https://api.openai.com/v1/chat/completions");
    expect((oaInit.headers as Record<string, string>).Authorization).toBe("Bearer oa-key");

    // Ollama
    vi.stubEnv("AI_PROVIDER", "ollama");
    vi.stubEnv("OLLAMA_BASE_URL", "http://127.0.0.1:11434");
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ response: "Hello from Llama" }), { status: 200 })
    );
    const ollamaRes = await generateCompletion([{ role: "user", content: "Hi" }]);
    expect(ollamaRes).toEqual({ ok: true, content: "Hello from Llama" });
    const [olUrl] = fetchMock.mock.calls[2] as [string, RequestInit];
    expect(olUrl).toBe("http://127.0.0.1:11434/api/generate");
  });

  it("wires live LLM study plan JSON through runCopilot schema parsing", async () => {
    writeJSON("attendance.json", [{ id: "s1", name: "Theory of Computation", attended: 16, total: 20 }]);
    writeJSON("tasks.json", []);
    writeJSON("exams.json", []);
    writeJSON("notes.json", []);
    writeJSON("vectors.json", []);

    vi.stubEnv("AI_PROVIDER", "openai");
    vi.stubEnv("AI_API_KEY", "oa-key");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content:
                    'Here is your plan:\n```json\n{"summary":"Focus on TOC pumping lemma","blocks":[{"date":"2026-12-09","subjectId":"s1","topic":"Pumping Lemma","durationMinutes":60}]}\n```',
                },
              },
            ],
          }),
          { status: 200 }
        )
      )
    );

    const result = await runCopilot("Create a study plan to prepare for my exams");
    expect(result.intent).toBe("study_plan");
    expect(result.studyPlan?.summary).toBe("Focus on TOC pumping lemma");
    expect(result.studyPlan?.blocks).toHaveLength(1);
    expect(result.studyPlan?.blocks[0]?.durationMinutes).toBe(60);
  });
});
