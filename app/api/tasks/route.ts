import crypto from "node:crypto";
import { z } from "zod";
import {
  handleCollectionDelete,
  handleCollectionGet,
  handleCollectionPost,
  handleCollectionPut,
} from "@/server/collection-route";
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
  return handleCollectionGet<Task>(request, FILENAME);
}

export async function POST(request: Request) {
  return handleCollectionPost(request, FILENAME, taskCreateSchema, "Invalid task payload.", (data) => ({
    ...data,
    id: data.id || `task-${crypto.randomUUID()}`,
  }));
}

export async function PUT(request: Request) {
  return handleCollectionPut<Task>(request, FILENAME, taskUpdateSchema, "Invalid task update payload.");
}

export async function DELETE(request: Request) {
  return handleCollectionDelete<Task>(request, FILENAME, "Task id is required.");
}
