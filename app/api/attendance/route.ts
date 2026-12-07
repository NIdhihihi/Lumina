import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJSON, writeJSON } from "../../../server/db";
import { guardMutationRequest, guardReadRequest } from "@/lib/security/api-auth";
import type { Subject } from "@/lib/types";

const FILENAME = "attendance.json";
export const runtime = "nodejs";

const scheduleSlotSchema = z.object({
  day: z.number().int().min(0).max(6),
  time: z.string().trim().min(1).max(32),
});

const subjectCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  code: z.string().trim().max(32).optional(),
  color: z.string().trim().max(32).optional(),
  schedule: z.array(scheduleSlotSchema).max(30).optional(),
  type: z.enum(["college", "personal"]).optional(),
});

const subjectUpdateSchema = subjectCreateSchema.extend({
  id: z.string().trim().min(1).max(128),
  attended: z.number().int().min(0).max(10_000),
  total: z.number().int().min(0).max(10_000),
});

export async function GET(request: Request) {
  const denied = guardReadRequest(request);
  if (denied) return denied;

  const subjects = readJSON<Subject[]>(FILENAME, []);
  return NextResponse.json(subjects);
}

export async function POST(request: Request) {
  const denied = guardMutationRequest(request);
  if (denied) return denied;

  const rawBody = await request.json().catch(() => null);
  const parsed = subjectCreateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid subject payload." }, { status: 400 });
  }

  const subjects = readJSON<Subject[]>(FILENAME, []);
  const newSubject: Subject = {
    ...parsed.data,
    id: `sub-${crypto.randomUUID()}`,
    attended: 0,
    total: 0,
  };
  subjects.push(newSubject);
  writeJSON(FILENAME, subjects);
  return NextResponse.json(newSubject);
}

export async function PUT(request: Request) {
  const denied = guardMutationRequest(request);
  if (denied) return denied;

  const rawBody = await request.json().catch(() => null);
  const parsed = subjectUpdateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid subject update payload." }, { status: 400 });
  }

  let subjects = readJSON<Subject[]>(FILENAME, []);
  subjects = subjects.map((s) => (s.id === parsed.data.id ? parsed.data : s));
  writeJSON(FILENAME, subjects);
  return NextResponse.json(parsed.data);
}

export async function DELETE(request: Request) {
  const denied = guardMutationRequest(request, { expectJson: false });
  if (denied) return denied;

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Subject id is required." }, { status: 400 });
  }

  let subjects = readJSON<Subject[]>(FILENAME, []);
  subjects = subjects.filter((s) => s.id !== id);
  writeJSON(FILENAME, subjects);
  return NextResponse.json({ success: true });
}
