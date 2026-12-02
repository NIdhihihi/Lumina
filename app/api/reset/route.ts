import { NextResponse } from "next/server";
import { writeJSON } from "@/server/db";
import { checkResetAuth } from "@/lib/security/api-auth";

export const runtime = "nodejs";

const ALLOWED_TARGETS = new Set(["all", "tasks", "expenses", "notes", "timetable", "chat"]);
const RESET_CONFIRMATION_TOKEN = "RESET_LUMINA_DATA";

export async function POST(request: Request) {
  const auth = checkResetAuth(request);
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.error },
      { status: auth.status ?? 403, headers: auth.headers }
    );
  }

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
    }

    const { target = "all", confirm } = body as { target?: string; confirm?: string };
    if (confirm !== RESET_CONFIRMATION_TOKEN) {
      return NextResponse.json(
        { error: "Confirmation token is required to reset data." },
        { status: 400 }
      );
    }

    if (typeof target !== "string" || !ALLOWED_TARGETS.has(target)) {
      return NextResponse.json({ error: "Invalid reset target." }, { status: 400 });
    }

    if (target === "all" || target === "tasks") {
      writeJSON("tasks.json", []);
    }
    if (target === "all" || target === "expenses") {
      writeJSON("expenses.json", []);
    }
    if (target === "all" || target === "notes") {
      writeJSON("notes.json", []);
      writeJSON("vectors.json", []);
    }
    if (target === "all" || target === "timetable") {
      writeJSON("timetable.json", []);
    }
    if (target === "all" || target === "chat") {
      writeJSON("chat-history.json", []);
    }

    return NextResponse.json({ success: true, target });
  } catch {
    return NextResponse.json({ error: "Reset failed" }, { status: 500 });
  }
}
