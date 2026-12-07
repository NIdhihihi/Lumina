import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJSON, withFileLock, writeJSON } from "@/server/db";
import { handleCollectionGet, parseJsonWithSchema } from "@/server/collection-route";
import { guardMutationRequest } from "@/lib/security/api-auth";
import type { ClassSession } from "@/lib/types";

export const runtime = "nodejs";
const FILENAME = "timetable.json";

const sessionSchema = z.object({
  id: z.string().trim().min(1).max(128).optional(),
  subjectId: z.string().trim().min(1).max(128),
  dayOfWeek: z.union([
    z.literal(0),
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
    z.literal(5),
    z.literal(6),
  ]),
  startTime: z.string().trim().min(1).max(20),
  endTime: z.string().trim().min(1).max(20),
  location: z.string().trim().max(120).optional(),
});

const timetablePostSchema = z.union([z.array(sessionSchema).max(100), sessionSchema]);

export async function GET(request: Request) {
  return handleCollectionGet<ClassSession>(request, FILENAME);
}

export async function POST(request: Request) {
  const denied = guardMutationRequest(request);
  if (denied) return denied;

  const { searchParams } = new URL(request.url);
  const isReplace = searchParams.get("replace") === "true";
  const parsed = await parseJsonWithSchema(request, timetablePostSchema, "Invalid timetable payload.");
  if (!parsed.ok) return parsed.response;

  const result = await withFileLock(FILENAME, async () => {
    const existing = isReplace ? [] : readJSON<ClassSession[]>(FILENAME, []);
    if (Array.isArray(parsed.data)) {
      const newSessions: ClassSession[] = parsed.data.map((s) => ({
        ...s,
        id: s.id || `cls-${crypto.randomUUID()}`,
      }));
      const combined = [...existing, ...newSessions];
      writeJSON(FILENAME, combined);
      return combined;
    }

    const newSession: ClassSession = {
      ...parsed.data,
      id: parsed.data.id || `cls-${crypto.randomUUID()}`,
    };
    existing.push(newSession);
    writeJSON(FILENAME, existing);
    return newSession;
  });

  return NextResponse.json(result);
}
