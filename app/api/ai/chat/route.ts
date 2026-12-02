import { NextResponse } from "next/server";
import { readJSON, writeJSON } from "@/server/db";
import { runCopilot } from "@/lib/ai/orchestrator";
import { checkChatAuth, checkRateLimit, getClientIp } from "@/lib/security/api-auth";
import type { ChatMessage } from "@/lib/types";

export const runtime = "nodejs";
const FILENAME = "chat-history.json";
const MAX_PROMPT_LENGTH = 4000;

export async function GET() {
  const history = readJSON<ChatMessage[]>(FILENAME, []);
  return NextResponse.json(history);
}

export async function POST(request: Request) {
  const auth = checkChatAuth(request);
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.error, aiUnavailable: true },
      { status: auth.status ?? 401, headers: auth.headers }
    );
  }

  const clientIp = getClientIp(request);
  const limit = checkRateLimit(`ai-chat:${clientIp}`, 20, 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Please wait before sending another message.", aiUnavailable: true },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
    );
  }

  try {
    const body = await request.json().catch(() => null);
    const prompt = body && typeof body === "object" ? (body as { prompt?: unknown }).prompt : undefined;
    if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
      return NextResponse.json({ error: "Prompt is required." }, { status: 400 });
    }
    if (prompt.length > MAX_PROMPT_LENGTH) {
      return NextResponse.json(
        { error: `Prompt exceeds maximum length of ${MAX_PROMPT_LENGTH} characters.` },
        { status: 400 }
      );
    }

    const result = await runCopilot(prompt);

    const newChat = {
      id: Date.now().toString(),
      prompt,
      response: result.response,
      timestamp: new Date().toISOString(),
      intent: result.intent,
      sources: result.sources,
      studyPlan: result.studyPlan,
      taskPriorities: result.taskPriorities,
      recommendation: result.recommendation,
      aiUnavailable: result.aiUnavailable ?? false,
      toolData: result.toolData,
    };

    if (!result.aiUnavailable) {
      const history = readJSON<ChatMessage[]>(FILENAME, []);
      history.push(newChat);
      writeJSON(FILENAME, history);
    }

    return NextResponse.json(newChat);
  } catch {
    return NextResponse.json({ error: "Unexpected server error", aiUnavailable: true }, { status: 500 });
  }
}
