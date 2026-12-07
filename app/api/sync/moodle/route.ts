import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { readJSON, writeJSON } from "@/server/db";
import { parseMoodleIcal } from "@/lib/sync/moodle-ical";
import { parseGoogleClassroomItem, SAMPLE_GOOGLE_CLASSROOM_DATA } from "@/lib/sync/google-classroom";
import { calculateDailyStress } from "@/lib/sync/stress-meter";
import { fetchSafeText } from "@/lib/security/safe-fetch";
import { guardMutationRequest } from "@/lib/security/api-auth";
import type { ScannedDeadline } from "@/lib/sync/scanner";
import type { Task, Exam, ClassSession } from "@/lib/types";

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

    let deadlines: ScannedDeadline[] = [];
    let isDemoData = false;

    if (action === "sync_moodle_url") {
      if (!icalUrl || typeof icalUrl !== "string" || !icalUrl.trim()) {
        return NextResponse.json(
          { success: false, error: "Please provide a valid HTTPS Moodle calendar URL." },
          { status: 400 }
        );
      }

      let content: string;
      try {
        content = await fetchSafeText(icalUrl);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Failed to fetch Moodle feed.";
        return NextResponse.json({ success: false, error: message }, { status: 400 });
      }

      if (!content.includes("BEGIN:VEVENT")) {
        return NextResponse.json(
          { success: false, error: "The URL did not return a valid iCalendar (.ics) feed containing events." },
          { status: 422 }
        );
      }

      const moodleEvents = parseMoodleIcal(content);
      deadlines = moodleEvents.map((evt) => ({
        emailId: evt.id,
        sender: "moodle_notifications@university.edu",
        matchedKeywords: [evt.type],
        urgency: evt.urgency,
        subjectHint: evt.courseName,
        detectedDate: evt.dueDate,
        extractedTitle: evt.title,
        stressScore: evt.urgency === "high" ? 8 : 5,
      }));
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

      const moodleEvents = parseMoodleIcal(icalText);
      deadlines = moodleEvents.map((evt) => ({
        emailId: evt.id,
        sender: "moodle_notifications@university.edu",
        matchedKeywords: [evt.type],
        urgency: evt.urgency,
        subjectHint: evt.courseName,
        detectedDate: evt.dueDate,
        extractedTitle: evt.title,
        stressScore: evt.urgency === "high" ? 8 : 5,
      }));
    } else if (action === "sync_classroom") {
      isDemoData = true;
      deadlines = SAMPLE_GOOGLE_CLASSROOM_DATA.map((item) => {
        const parsed = parseGoogleClassroomItem(item, item.courseName);
        return {
          emailId: parsed.id,
          sender: "classroom_notifications@google.com",
          matchedKeywords: ["assignment", "coursework"],
          urgency: parsed.urgency,
          subjectHint: parsed.courseName,
          detectedDate: parsed.dueDate,
          extractedTitle: `[Demo: ${parsed.courseName}] ${parsed.title}`,
          stressScore: parsed.urgency === "high" ? 8 : 5,
        };
      });
    } else {
      return NextResponse.json({ success: false, error: "Unsupported sync action." }, { status: 400 });
    }

    if (deadlines.length === 0) {
      return NextResponse.json({ success: false, error: "No deadlines found in feed." }, { status: 422 });
    }

    // 1. Update sync.json with new deadlines & recalculate stress meter
    interface SyncFileState {
      emails: unknown[];
      scannedDeadlines: ScannedDeadline[];
      stressSummary?: unknown;
      lastSynced?: string;
    }
    const existingSync = readJSON<SyncFileState>("sync.json", { emails: [], scannedDeadlines: [] });
    const existingDeadlines: ScannedDeadline[] = existingSync.scannedDeadlines || [];
    const mergedDeadlines = [
      ...existingDeadlines.filter((d) => !deadlines.some((n) => n.emailId === d.emailId)),
      ...deadlines,
    ];

    // 2. Automatically sync deadlines into Kanban tasks without resetting progress on existing tasks
    const existingTasks = readJSON<Task[]>("tasks.json", []);
    const existingById = new Map(existingTasks.map((t) => [t.id, t]));
    const newTasks: Task[] = deadlines.map((d) => {
      const id = taskIdFromEmailId(d.emailId);
      const prev = existingById.get(id);
      return {
        id,
        title: d.extractedTitle,
        description: `Imported deadline from ${d.subjectHint || "Coursework"}. Due on ${d.detectedDate}.`,
        status: prev?.status ?? "want_to_do",
        priority: d.urgency,
        dueDate: d.detectedDate,
        projectName: d.subjectHint || "College Portal Sync",
        phase: prev?.phase ?? "Active Submissions",
        assignee: prev?.assignee ?? { name: "You", avatar: "👤" },
      };
    });

    const mergedTasks = [
      ...existingTasks.filter((t) => !newTasks.some((n) => n.id === t.id)),
      ...newTasks,
    ];
    writeJSON("tasks.json", mergedTasks);

    const exams = readJSON<Exam[]>("exams.json", []);
    const timetable = readJSON<ClassSession[]>("timetable.json", []);
    const stressSummary = calculateDailyStress(
      new Date(),
      30,
      mergedDeadlines,
      exams,
      mergedTasks,
      timetable
    );

    const updatedSync = {
      ...existingSync,
      scannedDeadlines: mergedDeadlines,
      stressSummary,
      lastSynced: new Date().toISOString(),
    };
    writeJSON("sync.json", updatedSync);

    return NextResponse.json({
      success: true,
      isDemoData,
      syncedCount: deadlines.length,
      deadlines,
      stressSummary,
      lastSynced: updatedSync.lastSynced,
    });
  } catch {
    return NextResponse.json({ success: false, error: "Sync failed due to an unexpected server error." }, { status: 500 });
  }
}
