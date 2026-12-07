import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { readJSON, withFileLock, writeJSON } from "@/server/db";
import {
  moodleEventsToDeadlines,
  recomputeStressFromWorkspace,
  SYNC_FILENAME,
  type SyncFileState,
} from "@/server/sync-helper";
import { parseMoodleIcal } from "@/lib/sync/moodle-ical";
import { fetchSafeText } from "@/lib/security/safe-fetch";
import { guardMutationRequest } from "@/lib/security/api-auth";
import type { ScannedDeadline } from "@/lib/sync/scanner";
import type { Task } from "@/lib/types";

export const runtime = "nodejs";
const MAX_ICAL_TEXT_CHARS = 1_000_000;

function taskIdFromEmailId(emailId: string): string {
  const hash = crypto.createHash("sha256").update(emailId).digest("hex").slice(0, 12);
  const slug = emailId.replace(/[^a-zA-Z0-9-]/g, "").slice(0, 24);
  return slug ? `task-${slug}-${hash}` : `task-${hash}`;
}

export async function POST(request: Request) {
  const denied = guardMutationRequest(request);
  if (denied) return denied;
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid JSON request body." }, { status: 400 });
    }

    const { action, icalText, icalUrl } = body as {
      action?: string;
      icalText?: string;
      icalUrl?: string;
    };

    let rawIcal = "";
    if (action === "sync_moodle_url") {
      if (!icalUrl || typeof icalUrl !== "string" || !icalUrl.trim()) {
        return NextResponse.json(
          { success: false, error: "Please provide a valid HTTPS Moodle calendar URL." },
          { status: 400 }
        );
      }
      try {
        rawIcal = await fetchSafeText(icalUrl);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Failed to fetch Moodle feed.";
        return NextResponse.json({ success: false, error: message }, { status: 400 });
      }
      if (!rawIcal.includes("BEGIN:VEVENT")) {
        return NextResponse.json(
          { success: false, error: "The URL did not return a valid iCalendar (.ics) feed containing events." },
          { status: 422 }
        );
      }
    } else if (action === "sync_moodle_text") {
      if (!icalText || typeof icalText !== "string" || !icalText.includes("BEGIN:VEVENT")) {
        return NextResponse.json(
          { success: false, error: "Please paste valid iCalendar (.ics) content containing BEGIN:VEVENT entries." },
          { status: 400 }
        );
      }
      if (icalText.length > MAX_ICAL_TEXT_CHARS) {
        return NextResponse.json(
          { success: false, error: "Pasted iCalendar content exceeds the 1 MB limit." },
          { status: 413 }
        );
      }
      rawIcal = icalText;
    } else {
      return NextResponse.json({ success: false, error: "Unsupported sync action." }, { status: 400 });
    }

    const deadlines: ScannedDeadline[] = moodleEventsToDeadlines(parseMoodleIcal(rawIcal));
    if (deadlines.length === 0) {
      return NextResponse.json({ success: false, error: "No deadlines found in feed." }, { status: 422 });
    }

    const mergedTasks = await withFileLock("tasks.json", async () => {
      const existingTasks = readJSON<Task[]>("tasks.json", []);
      const existingById = new Map(existingTasks.map((t) => [t.id, t]));
      const syncedTasks: Task[] = deadlines.map((d) => {
        const id = taskIdFromEmailId(d.emailId);
        const prev = existingById.get(id);
        return {
          id,
          title: d.extractedTitle,
          description: `Imported deadline from ${d.subjectHint || "Coursework"}. Due on ${d.detectedDate}.`,
          status: prev?.status ?? "want_to_do",
          priority: d.urgency,
          dueDate: d.detectedDate,
          projectName: d.subjectHint || "Moodle Sync",
          phase: prev?.phase ?? "Active Submissions",
          assignee: prev?.assignee ?? { name: "You", avatar: "👤" },
        };
      });
      const updated = [
        ...existingTasks.filter((t) => !syncedTasks.some((n) => n.id === t.id)),
        ...syncedTasks,
      ];
      writeJSON("tasks.json", updated);
      return updated;
    });

    const syncResult = await withFileLock(SYNC_FILENAME, async () => {
      const existingSync = readJSON<SyncFileState>(SYNC_FILENAME, {
        lastSynced: new Date().toISOString(),
        emails: [],
        scannedDeadlines: [],
      });
      const existingDeadlines = existingSync.scannedDeadlines || [];
      const mergedDeadlines = [
        ...existingDeadlines.filter((d) => !deadlines.some((n) => n.emailId === d.emailId)),
        ...deadlines,
      ];
      const stressSummary = recomputeStressFromWorkspace(mergedDeadlines, mergedTasks);
      const lastSynced = new Date().toISOString();

      writeJSON(SYNC_FILENAME, {
        ...existingSync,
        scannedDeadlines: mergedDeadlines,
        stressSummary,
        lastSynced,
      });

      return { stressSummary, lastSynced };
    });

    return NextResponse.json({
      success: true,
      syncedCount: deadlines.length,
      deadlines,
      stressSummary: syncResult.stressSummary,
      lastSynced: syncResult.lastSynced,
    });
  } catch {
    return NextResponse.json({ success: false, error: "Sync failed due to an unexpected server error." }, { status: 500 });
  }
}
