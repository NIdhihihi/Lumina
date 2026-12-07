import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJSON, writeJSON } from "@/server/db";
import { scanEmailBatch, type AcademicEmail } from "@/lib/sync/scanner";
import { calculateDailyStress } from "@/lib/sync/stress-meter";
import { guardMutationRequest, guardReadRequest } from "@/lib/security/api-auth";
import type { Exam, Task, ClassSession } from "@/lib/types";

export const runtime = "nodejs";
const FILENAME = "sync.json";
const MAX_EMAILS = 200;

const newEmailSchema = z.object({
  source: z.enum(["gmail", "moodle"]).default("moodle"),
  sender: z.string().trim().min(1).max(200).default("moodle_notifications@university.edu"),
  subject: z.string().trim().min(1).max(300),
  snippet: z.string().max(2000).default(""),
});

const gmailCalendarPostSchema = z.object({
  newEmail: newEmailSchema.optional(),
});

export async function GET(request: Request) {
  const denied = guardReadRequest(request);
  if (denied) return denied;

  const syncData = readJSON<{ lastSynced: string; emails: AcademicEmail[] }>(FILENAME, {
    lastSynced: new Date().toISOString(),
    emails: [],
  });

  const exams = readJSON<Exam[]>("exams.json", []);
  const tasks = readJSON<Task[]>("tasks.json", []);
  const timetable = readJSON<ClassSession[]>("timetable.json", []);

  const scannedDeadlines = scanEmailBatch(syncData.emails);
  const stressSummary = calculateDailyStress(
    new Date(),
    30,
    scannedDeadlines,
    exams,
    tasks,
    timetable
  );

  return NextResponse.json({
    lastSynced: syncData.lastSynced,
    emails: syncData.emails,
    scannedDeadlines,
    stressSummary,
  });
}

export async function POST(request: Request) {
  const denied = guardMutationRequest(request, { expectJson: false });
  if (denied) return denied;

  try {
    const syncData = readJSON<{ lastSynced: string; emails: AcademicEmail[] }>(FILENAME, {
      lastSynced: new Date().toISOString(),
      emails: [],
    });

    const rawText = await request.text();
    let parsedBody: z.infer<typeof gmailCalendarPostSchema> = {};
    if (rawText.trim()) {
      let jsonBody: unknown;
      try {
        jsonBody = JSON.parse(rawText);
      } catch {
        return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
      }
      const parsed = gmailCalendarPostSchema.safeParse(jsonBody);
      if (!parsed.success) {
        return NextResponse.json({ error: "Invalid email scan payload." }, { status: 400 });
      }
      parsedBody = parsed.data;
    }

    const nextEmails = [...syncData.emails];
    if (parsedBody.newEmail) {
      nextEmails.unshift({
        id: `mail-${crypto.randomUUID()}`,
        source: parsedBody.newEmail.source,
        sender: parsedBody.newEmail.sender,
        subject: parsedBody.newEmail.subject,
        snippet: parsedBody.newEmail.snippet,
        receivedAt: new Date().toISOString(),
      });
    }

    const boundedEmails = nextEmails.slice(0, MAX_EMAILS);
    const scannedDeadlines = scanEmailBatch(boundedEmails);
    const exams = readJSON<Exam[]>("exams.json", []);
    const tasks = readJSON<Task[]>("tasks.json", []);
    const timetable = readJSON<ClassSession[]>("timetable.json", []);
    const stressSummary = calculateDailyStress(
      new Date(),
      30,
      scannedDeadlines,
      exams,
      tasks,
      timetable
    );

    const lastSynced = new Date().toISOString();
    writeJSON(FILENAME, { lastSynced, emails: boundedEmails });

    return NextResponse.json({
      success: true,
      lastSynced,
      emails: boundedEmails,
      scannedDeadlines,
      stressSummary,
    });
  } catch {
    return NextResponse.json({ error: "Failed to scan academic deadlines." }, { status: 500 });
  }
}
