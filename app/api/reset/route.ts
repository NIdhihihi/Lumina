import { NextResponse } from "next/server";
import { withFileLock, writeJSON } from "@/server/db";
import { guardMutationRequest } from "@/lib/security/api-auth";

export const runtime = "nodejs";

const ALLOWED_TARGETS = new Set(["all", "attendance", "tasks", "expenses", "notes", "timetable", "chat"]);
const RESET_CONFIRMATION_TOKEN = "RESET_LUMINA_DATA";

export async function POST(request: Request) {
  const denied = guardMutationRequest(request, { mode: "reset", expectJson: true });
  if (denied) return denied;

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

    const clearFile = (filename: string) =>
      withFileLock(filename, async () => {
        writeJSON(filename, []);
      });

    if (target === "all" || target === "attendance") await clearFile("attendance.json");
    if (target === "all" || target === "tasks") await clearFile("tasks.json");
    if (target === "all" || target === "expenses") await clearFile("expenses.json");
    if (target === "all" || target === "notes") {
      await clearFile("notes.json");
      await clearFile("vectors.json");
    }
    if (target === "all" || target === "timetable") await clearFile("timetable.json");
    if (target === "all" || target === "chat") await clearFile("chat-history.json");

    return NextResponse.json({ success: true, target });
  } catch {
    return NextResponse.json({ error: "Reset failed" }, { status: 500 });
  }
}
