import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJSON, writeJSON } from "../../../server/db";
import { guardMutationRequest, guardReadRequest } from "@/lib/security/api-auth";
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

const timetablePostSchema = z.union([
  z.array(sessionSchema).max(100),
  sessionSchema,
]);

const sessionUpdateSchema = sessionSchema.extend({
  id: z.string().trim().min(1).max(128),
});

export async function GET(request: Request) {
  const denied = guardReadRequest(request);
  if (denied) return denied;

  const sessions = readJSON<ClassSession[]>(FILENAME, []);
  return NextResponse.json(sessions);
}

export async function POST(request: Request) {
  const denied = guardMutationRequest(request);
  if (denied) return denied;

  const { searchParams } = new URL(request.url);
  const isReplace = searchParams.get("replace") === "true";
  const rawBody = await request.json().catch(() => null);
  const parsed = timetablePostSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid timetable payload." }, { status: 400 });
  }

  const existing = isReplace ? [] : readJSON<ClassSession[]>(FILENAME, []);

  if (Array.isArray(parsed.data)) {
    const newSessions: ClassSession[] = parsed.data.map((s) => ({
      ...s,
      id: s.id || `cls-${crypto.randomUUID()}`,
    }));
    const combined = [...existing, ...newSessions];
    writeJSON(FILENAME, combined);
    return NextResponse.json(combined);
  }

  const newSession: ClassSession = {
    ...parsed.data,
    id: parsed.data.id || `cls-${crypto.randomUUID()}`,
  };
  existing.push(newSession);
  writeJSON(FILENAME, existing);
  return NextResponse.json(newSession);
}

export async function PUT(request: Request) {
  const denied = guardMutationRequest(request);
  if (denied) return denied;

  const rawBody = await request.json().catch(() => null);
  const parsed = sessionUpdateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid timetable update payload." }, { status: 400 });
  }

  let sessions = readJSON<ClassSession[]>(FILENAME, []);
  sessions = sessions.map((s) => (s.id === parsed.data.id ? parsed.data : s));
  writeJSON(FILENAME, sessions);
  return NextResponse.json(parsed.data);
}

export async function DELETE(request: Request) {
  const denied = guardMutationRequest(request, { expectJson: false });
  if (denied) return denied;

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Session id is required." }, { status: 400 });
  }

  let sessions = readJSON<ClassSession[]>(FILENAME, []);
  sessions = sessions.filter((s) => s.id !== id);
  writeJSON(FILENAME, sessions);
  return NextResponse.json({ success: true });
}
