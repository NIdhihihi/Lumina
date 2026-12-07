import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJSON, writeJSON } from "../../../server/db";
import { guardMutationRequest, guardReadRequest } from "@/lib/security/api-auth";
import type { Exam } from "@/lib/types";

export const runtime = "nodejs";
const FILENAME = "exams.json";

const examBaseSchema = z.object({
  subjectId: z.string().trim().min(1).max(128),
  title: z.string().trim().min(1).max(200),
  date: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .refine((v) => !Number.isNaN(Date.parse(v)), "Invalid exam date"),
  weight: z.enum(["low", "medium", "high"]).optional(),
});

const examUpdateSchema = examBaseSchema.extend({
  id: z.string().trim().min(1).max(128),
});

export async function GET(request: Request) {
  const denied = guardReadRequest(request);
  if (denied) return denied;

  const exams = readJSON<Exam[]>(FILENAME, []);
  return NextResponse.json(exams);
}

export async function POST(request: Request) {
  const denied = guardMutationRequest(request);
  if (denied) return denied;

  const rawBody = await request.json().catch(() => null);
  const parsed = examBaseSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid exam payload." }, { status: 400 });
  }

  const exams = readJSON<Exam[]>(FILENAME, []);
  const newExam: Exam = {
    ...parsed.data,
    id: `exam-${crypto.randomUUID()}`,
  };
  exams.push(newExam);
  writeJSON(FILENAME, exams);
  return NextResponse.json(newExam);
}

export async function PUT(request: Request) {
  const denied = guardMutationRequest(request);
  if (denied) return denied;

  const rawBody = await request.json().catch(() => null);
  const parsed = examUpdateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid exam update payload." }, { status: 400 });
  }

  let exams = readJSON<Exam[]>(FILENAME, []);
  exams = exams.map((e) => (e.id === parsed.data.id ? parsed.data : e));
  writeJSON(FILENAME, exams);
  return NextResponse.json(parsed.data);
}

export async function DELETE(request: Request) {
  const denied = guardMutationRequest(request, { expectJson: false });
  if (denied) return denied;

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Exam id is required." }, { status: 400 });
  }

  let exams = readJSON<Exam[]>(FILENAME, []);
  exams = exams.filter((e) => e.id !== id);
  writeJSON(FILENAME, exams);
  return NextResponse.json({ success: true });
}
