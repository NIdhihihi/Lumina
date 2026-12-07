import crypto from "node:crypto";
import { z } from "zod";
import {
  handleCollectionDelete,
  handleCollectionGet,
  handleCollectionPost,
  handleCollectionPut,
} from "@/server/collection-route";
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
  return handleCollectionGet<Subject>(request, FILENAME);
}

export async function POST(request: Request) {
  return handleCollectionPost(request, FILENAME, subjectCreateSchema, "Invalid subject payload.", (data) => ({
    ...data,
    id: `sub-${crypto.randomUUID()}`,
    attended: 0,
    total: 0,
  }));
}

export async function PUT(request: Request) {
  return handleCollectionPut<Subject>(request, FILENAME, subjectUpdateSchema, "Invalid subject update payload.");
}

export async function DELETE(request: Request) {
  return handleCollectionDelete<Subject>(request, FILENAME, "Subject id is required.");
}
