import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJSON, withFileLock, writeJSON } from "@/server/db";
import {
  mergeEmailAndExternalDeadlines,
  recomputeStressFromWorkspace,
  SYNC_FILENAME,
  type SyncFileState,
} from "@/server/sync-helper";
import { guardMutationRequest, guardReadRequest } from "@/lib/security/api-auth";

export const runtime = "nodejs";
const MAX_NOTICES = 200;

const newNoticeSchema = z.object({
  source: z.enum(["notice", "moodle", "university_portal"]).default("notice"),
  sender: z.string().trim().min(1).max(200).default("Manual Notice"),
  subject: z.string().trim().min(1).max(300),
  snippet: z.string().max(2000).default(""),
});

const deadlinesPostSchema = z.object({
  newNotice: newNoticeSchema.optional(),
});

export async function GET(request: Request) {
  const denied = guardReadRequest(request);
  if (denied) return denied;

  const syncData = readJSON<SyncFileState>(SYNC_FILENAME, {
    lastSynced: new Date().toISOString(),
    emails: [],
    scannedDeadlines: [],
  });

  const scannedDeadlines = mergeEmailAndExternalDeadlines(
    syncData.emails,
    syncData.scannedDeadlines
  );
  const stressSummary = recomputeStressFromWorkspace(scannedDeadlines);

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
    const rawText = await request.text();
    let parsedBody: z.infer<typeof deadlinesPostSchema> = {};
    if (rawText.trim()) {
      let jsonBody: unknown;
      try {
        jsonBody = JSON.parse(rawText);
      } catch {
        return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
      }
      const parsed = deadlinesPostSchema.safeParse(jsonBody);
      if (!parsed.success) {
        return NextResponse.json({ error: "Invalid notice scan payload." }, { status: 400 });
      }
      parsedBody = parsed.data;
    }

    const result = await withFileLock(SYNC_FILENAME, async () => {
      const syncData = readJSON<SyncFileState>(SYNC_FILENAME, {
        lastSynced: new Date().toISOString(),
        emails: [],
        scannedDeadlines: [],
      });

      const nextEmails = [...syncData.emails];
      if (parsedBody.newNotice) {
        nextEmails.unshift({
          id: `notice-${crypto.randomUUID()}`,
          source: parsedBody.newNotice.source,
          sender: parsedBody.newNotice.sender,
          subject: parsedBody.newNotice.subject,
          snippet: parsedBody.newNotice.snippet,
          receivedAt: new Date().toISOString(),
        });
      }

      const boundedNotices = nextEmails.slice(0, MAX_NOTICES);
      const scannedDeadlines = mergeEmailAndExternalDeadlines(
        boundedNotices,
        syncData.scannedDeadlines
      );
      const stressSummary = recomputeStressFromWorkspace(scannedDeadlines);
      const lastSynced = new Date().toISOString();

      writeJSON(SYNC_FILENAME, {
        lastSynced,
        emails: boundedNotices,
        scannedDeadlines,
        stressSummary,
      });

      return { lastSynced, emails: boundedNotices, scannedDeadlines, stressSummary };
    });

    return NextResponse.json({ success: true, ...result });
  } catch {
    return NextResponse.json({ error: "Failed to scan academic deadlines." }, { status: 500 });
  }
}
