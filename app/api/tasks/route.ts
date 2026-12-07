import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJSON, writeJSON } from "../../../server/db";
import { guardMutationRequest, guardReadRequest } from "@/lib/security/api-auth";
import type { Task } from "@/lib/types";

export const runtime = "nodejs";
const FILENAME = "tasks.json";

const taskBaseSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000).optional(),
  status: z.enum(["want_to_do", "doing", "done", "todo"]).default("want_to_do"),
  priority: z.enum(["low", "medium", "high"]).default("medium"),
  dueDate: z.string().max(40).optional(),
  subjectId: z.string().max(128).optional(),
  projectName: z.string().max(120).optional(),
  phase: z.string().max(120).optional(),
  assignee: z
    .object({
      name: z.string().trim().min(1).max(80),
      avatar: z.string().trim().min(1).max(32),
    })
    .optional(),
  attendancePercent: z.number().finite().min(0).max(100).optional(),
  safeBunks: z.number().finite().optional(),
});

const taskCreateSchema = taskBaseSchema.extend({
  id: z.string().trim().min(1).max(128).optional(),
});

const taskUpdateSchema = taskBaseSchema.extend({
  id: z.string().trim().min(1).max(128),
});

export async function GET(request: Request) {
  const denied = guardReadRequest(request);
  if (denied) return denied;

  const tasks = readJSON<Task[]>(FILENAME, []);
  return NextResponse.json(tasks);
}

export async function POST(request: Request) {
  const denied = guardMutationRequest(request);
  if (denied) return denied;

  const rawBody = await request.json().catch(() => null);
  const parsed = taskCreateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid task payload." }, { status: 400 });
  }

  const tasks = readJSON<Task[]>(FILENAME, []);
  const newTask: Task = {
    ...parsed.data,
    id: parsed.data.id || `task-${crypto.randomUUID()}`,
  };
  tasks.push(newTask);
  writeJSON(FILENAME, tasks);
  return NextResponse.json(newTask);
}

export async function PUT(request: Request) {
  const denied = guardMutationRequest(request);
  if (denied) return denied;

  const rawBody = await request.json().catch(() => null);
  const parsed = taskUpdateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid task update payload." }, { status: 400 });
  }

  let tasks = readJSON<Task[]>(FILENAME, []);
  tasks = tasks.map((t) => (t.id === parsed.data.id ? parsed.data : t));
  writeJSON(FILENAME, tasks);
  return NextResponse.json(parsed.data);
}

export async function DELETE(request: Request) {
  const denied = guardMutationRequest(request, { expectJson: false });
  if (denied) return denied;

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Task id is required." }, { status: 400 });
  }

  let tasks = readJSON<Task[]>(FILENAME, []);
  tasks = tasks.filter((t) => t.id !== id);
  writeJSON(FILENAME, tasks);
  return NextResponse.json({ success: true });
}
