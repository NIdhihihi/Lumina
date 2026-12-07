import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as resetPost } from "@/app/api/reset/route";
import { POST as moodlePost } from "@/app/api/sync/moodle/route";
import { GET as chatGet, POST as chatPost } from "@/app/api/ai/chat/route";
import { GET as collabGet, POST as collabPost } from "@/app/api/collaboration/route";
import { GET as expensesGet, POST as expensesPost } from "@/app/api/expenses/route";
import { POST as examsPost } from "@/app/api/exams/route";
import { POST as gmailSyncPost } from "@/app/api/sync/gmail-calendar/route";
import { resetRateLimitStoreForTests } from "@/lib/security/api-auth";
import { readJSON, writeJSON } from "@/server/db";

let tmpDir = "";

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "lumina-route-test-"));
  vi.stubEnv("LUMINA_DATA_DIR", tmpDir);
  vi.stubEnv("AI_API_KEY", "");
  vi.stubEnv("AI_PROVIDER", "anthropic");
  vi.stubEnv("EMBEDDING_PROVIDER", "local");
  vi.stubEnv("LUMINA_ADMIN_SECRET", "");
  vi.stubEnv("LUMINA_API_SECRET", "");
  vi.stubEnv("LUMINA_BASIC_AUTH", "");
  resetRateLimitStoreForTests();
});

afterEach(() => {
  vi.unstubAllEnvs();
  if (tmpDir && fs.existsSync(tmpDir)) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

describe("server/db sample seed fallback and atomic writes", () => {
  it("falls back to *.sample.json when live JSON is absent and preserves sample on write", () => {
    fs.writeFileSync(
      path.join(tmpDir, "tasks.sample.json"),
      JSON.stringify([{ id: "seed-1", title: "Sample Task", status: "want_to_do", priority: "low" }]),
      "utf-8"
    );

    const seeded = readJSON<Array<{ id: string }>>("tasks.json", []);
    expect(seeded).toHaveLength(1);
    expect(seeded[0]?.id).toBe("seed-1");

    writeJSON("tasks.json", [{ id: "live-1", title: "Live Task", status: "doing", priority: "high" }]);

    const live = readJSON<Array<{ id: string }>>("tasks.json", []);
    expect(live).toHaveLength(1);
    expect(live[0]?.id).toBe("live-1");

    const sampleAfter = JSON.parse(
      fs.readFileSync(path.join(tmpDir, "tasks.sample.json"), "utf-8")
    ) as Array<{ id: string }>;
    expect(sampleAfter[0]?.id).toBe("seed-1");
  });
});

describe("POST /api/reset", () => {
  it("blocks unauthenticated resets outside development", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const req = new Request("http://localhost/api/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ target: "tasks", confirm: "RESET_LUMINA_DATA" }),
    });
    const res = await resetPost(req);
    expect(res.status).toBe(403);
  });

  it("requires confirmation token and validates targets when authorized", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("LUMINA_ADMIN_SECRET", "top-secret-admin");

    writeJSON("tasks.json", [{ id: "t-1", title: "Keep me" }]);

    const badConfirm = new Request("http://localhost/api/reset", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-lumina-secret": "top-secret-admin",
      },
      body: JSON.stringify({ target: "tasks", confirm: "WRONG" }),
    });
    expect((await resetPost(badConfirm)).status).toBe(400);

    const badTarget = new Request("http://localhost/api/reset", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer top-secret-admin",
      },
      body: JSON.stringify({ target: "unknown_target", confirm: "RESET_LUMINA_DATA" }),
    });
    expect((await resetPost(badTarget)).status).toBe(400);

    const okReq = new Request("http://localhost/api/reset", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-lumina-secret": "top-secret-admin",
      },
      body: JSON.stringify({ target: "tasks", confirm: "RESET_LUMINA_DATA" }),
    });
    const okRes = await resetPost(okReq);
    expect(okRes.status).toBe(200);
    expect(readJSON<unknown[]>("tasks.json", [{ id: "stale" }])).toEqual([]);
  });
});

describe("POST /api/sync/moodle", () => {
  it("rejects non-HTTPS and SSRF URLs without falling back to sample data", async () => {
    const req = new Request("http://localhost/api/sync/moodle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "sync_moodle_url", icalUrl: "http://127.0.0.1/cal.ics" }),
    });
    const res = await moodlePost(req);
    expect(res.status).toBe(400);
    const data = (await res.json()) as { success: boolean; error?: string };
    expect(data.success).toBe(false);
    expect(data.error).toMatch(/HTTPS/i);
  });

  it("rejects malformed icalText and parses valid VEVENT payloads", async () => {
    const badTextReq = new Request("http://localhost/api/sync/moodle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "sync_moodle_text", icalText: "not an ics feed" }),
    });
    expect((await moodlePost(badTextReq)).status).toBe(400);

    const validIcs = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:quiz-101@moodle",
      "SUMMARY:CS201 Quiz 1",
      "DTSTART:20261215T100000Z",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const okReq = new Request("http://localhost/api/sync/moodle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "sync_moodle_text", icalText: validIcs }),
    });
    const okRes = await moodlePost(okReq);
    expect(okRes.status).toBe(200);
    const data = (await okRes.json()) as {
      success: boolean;
      isDemoData: boolean;
      syncedCount: number;
    };
    expect(data.success).toBe(true);
    expect(data.isDemoData).toBe(false);
    expect(data.syncedCount).toBe(1);
  });
});

describe("POST /api/ai/chat", () => {
  it("enforces auth when API key/secret is configured and validates prompt bounds", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AI_API_KEY", "sk-test-123");

    const unauthReq = new Request("http://localhost/api/ai/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "Check attendance" }),
    });
    expect((await chatPost(unauthReq)).status).toBe(403);

    vi.stubEnv("LUMINA_API_SECRET", "chat-secret");
    const badAuthReq = new Request("http://localhost/api/ai/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "Check attendance" }),
    });
    expect((await chatPost(badAuthReq)).status).toBe(401);

    const emptyPromptReq = new Request("http://localhost/api/ai/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-lumina-secret": "chat-secret",
      },
      body: JSON.stringify({ prompt: "   " }),
    });
    expect((await chatPost(emptyPromptReq)).status).toBe(400);

    const oversizedReq = new Request("http://localhost/api/ai/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-lumina-secret": "chat-secret",
      },
      body: JSON.stringify({ prompt: "a".repeat(4001) }),
    });
    expect((await chatPost(oversizedReq)).status).toBe(400);
  });

  it("rate limits repeated chat requests per client IP", async () => {
    for (let i = 0; i < 20; i++) {
      const req = new Request("http://localhost/api/ai/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-real-ip": "203.0.113.99",
        },
        body: JSON.stringify({ prompt: "" }),
      });
      const res = await chatPost(req);
      expect(res.status).toBe(400);
    }

    const limitedReq = new Request("http://localhost/api/ai/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-real-ip": "203.0.113.99",
      },
      body: JSON.stringify({ prompt: "hello" }),
    });
    const limitedRes = await chatPost(limitedReq);
    expect(limitedRes.status).toBe(429);
    expect(limitedRes.headers.get("Retry-After")).toBeTruthy();
  });
});

describe("/api/collaboration", () => {
  it("validates schemas, tracks independent board versions, rejects stale writes, and replays mutation receipts", async () => {
    const initial = (await (
      await collabGet(new Request("http://localhost/api/collaboration"))
    ).json()) as {
      whiteboardVersion: number;
      pasteboardVersion: number;
    };
    expect(initial.whiteboardVersion).toBe(1);
    expect(initial.pasteboardVersion).toBe(1);

    const badMsg = new Request("http://localhost/api/collaboration", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "send_message",
        payload: { senderId: "alex", content: 12345 },
      }),
    });
    expect((await collabPost(badMsg)).status).toBe(400);

    const wbPayload = {
      action: "update_whiteboard",
      expectedVersion: 1,
      mutationId: "mut-wb-1",
      payload: {
        elements: [{ id: "g1", type: "XOR", x: 100, y: 80, label: "Sum", color: "#8b5cf6" }],
      },
      announcement: {
        senderId: "alex",
        senderName: "Alex",
        senderAvatar: "👨‍💻",
        content: "Pinned XOR gate",
        pinnedType: "whiteboard",
        pinnedTitle: "Logic Circuit",
      },
    };

    const firstRes = await collabPost(
      new Request("http://localhost/api/collaboration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(wbPayload),
      })
    );
    expect(firstRes.status).toBe(200);
    const firstJson = (await firstRes.json()) as {
      whiteboardVersion: number;
      pasteboardVersion: number;
      committedVersion: number;
      announcementMessage?: { id: string };
    };
    expect(firstJson.whiteboardVersion).toBe(2);
    expect(firstJson.pasteboardVersion).toBe(1);
    expect(firstJson.committedVersion).toBe(2);
    expect(firstJson.announcementMessage?.id).toBeTruthy();

    // Competing stale write with a different mutationId gets 409 without duplicating announcements
    const conflictRes = await collabPost(
      new Request("http://localhost/api/collaboration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...wbPayload, mutationId: "mut-wb-competing" }),
      })
    );
    expect(conflictRes.status).toBe(409);

    // Exact retry with original mutationId replays receipt cleanly
    const replayRes = await collabPost(
      new Request("http://localhost/api/collaboration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(wbPayload),
      })
    );
    expect(replayRes.status).toBe(200);
    const replayJson = (await replayRes.json()) as { whiteboardVersion: number };
    expect(replayJson.whiteboardVersion).toBe(2);

    const stateAfter = (await (
      await collabGet(new Request("http://localhost/api/collaboration"))
    ).json()) as { messages: unknown[] };
    expect(stateAfter.messages).toHaveLength(1);
  });
});

describe("Audit Security & Reliability Hardening", () => {
  it("blocks cross-origin and non-JSON CSRF mutation requests and enforces prod workspace auth", async () => {
    const crossOriginReq = new Request("http://localhost/api/expenses", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "https://evil.example",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ description: "Coffee", amount: 50 }),
    });
    expect((await expensesPost(crossOriginReq)).status).toBe(403);

    const textPlainReq = new Request("http://localhost/api/expenses", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ description: "Coffee", amount: 50 }),
    });
    expect((await expensesPost(textPlainReq)).status).toBe(415);

    vi.stubEnv("NODE_ENV", "production");
    expect((await expensesGet(new Request("http://localhost/api/expenses"))).status).toBe(403);
    expect((await chatGet(new Request("http://localhost/api/ai/chat"))).status).toBe(403);
  });

  it("validates expense/exam schemas, bounds scanner day offsets, preserves task status, and refuses corrupt JSON wipes", async () => {
    const badExpense = await expensesPost(
      new Request("http://localhost/api/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description: "Lunch", amount: "not-a-number" }),
      })
    );
    expect(badExpense.status).toBe(400);

    const titleExpense = await expensesPost(
      new Request("http://localhost/api/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Iced Coffee", amount: 80, category: "Food", type: "bad" }),
      })
    );
    expect(titleExpense.status).toBe(200);
    const savedExp = (await titleExpense.json()) as { description: string };
    expect(savedExp.description).toBe("Iced Coffee");

    const badExam = await examsPost(
      new Request("http://localhost/api/exams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subjectId: "sub-1", title: "Midterm", date: "not-a-date" }),
      })
    );
    expect(badExam.status).toBe(400);

    // Poison-pill date phrase does not crash scanner with RangeError
    const poisonSync = await gmailSyncPost(
      new Request("http://localhost/api/sync/gmail-calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newEmail: {
            source: "moodle",
            subject: "Exam schedule",
            snippet: "Final exam in 999999999999 days",
          },
        }),
      })
    );
    expect(poisonSync.status).toBe(200);

    // Moodle re-sync preserves existing task status
    const validIcs = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:lab-42@moodle",
      "SUMMARY:CS301 Lab 4",
      "DTSTART:20261215T100000Z",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    await moodlePost(
      new Request("http://localhost/api/sync/moodle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sync_moodle_text", icalText: validIcs }),
      })
    );
    const tasksAfterFirst = readJSON<Array<{ id: string; status: string }>>("tasks.json", []);
    expect(tasksAfterFirst).toHaveLength(1);
    writeJSON("tasks.json", [{ ...tasksAfterFirst[0], status: "doing" }]);

    await moodlePost(
      new Request("http://localhost/api/sync/moodle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sync_moodle_text", icalText: validIcs }),
      })
    );
    const tasksAfterResync = readJSON<Array<{ id: string; status: string }>>("tasks.json", []);
    expect(tasksAfterResync[0]?.status).toBe("doing");

    // Corrupt JSON on disk throws instead of returning [] silently
    fs.writeFileSync(path.join(tmpDir, "notes.json"), "{corrupt-json", "utf-8");
    expect(() => readJSON("notes.json", [])).toThrow();
  });

  it("routes attendance policy questions to document RAG and summarizes workspace offline", async () => {
    const policyRes = await chatPost(
      new Request("http://localhost/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-real-ip": "198.51.100.77" },
        body: JSON.stringify({ prompt: "What is the 75% attendance policy for exams?" }),
      })
    );
    expect(policyRes.status).toBe(200);
    const policyData = (await policyRes.json()) as { intent: string; response: string };
    expect(policyData.intent).toBe("document");
    expect(policyData.response).not.toContain("not found in your attendance records");

    const summaryRes = await chatPost(
      new Request("http://localhost/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-real-ip": "198.51.100.78" },
        body: JSON.stringify({ prompt: "Summarize my current tasks and subjects" }),
      })
    );
    expect(summaryRes.status).toBe(200);
    const summaryData = (await summaryRes.json()) as { intent: string; response: string };
    expect(summaryData.intent).toBe("general");
    expect(summaryData.response).toContain("Workspace Summary");
  });
});
