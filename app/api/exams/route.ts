import crypto from "node:crypto";
import { z } from "zod";
import {
  handleCollectionDelete,
  handleCollectionGet,
  handleCollectionPost,
  handleCollectionPut,
} from "@/server/collection-route";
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
  return handleCollectionGet<Exam>(request, FILENAME);
}

export async function POST(request: Request) {
  return handleCollectionPost(request, FILENAME, examBaseSchema, "Invalid exam payload.", (data) => ({
    ...data,
    id: `exam-${crypto.randomUUID()}`,
  }));
}

export async function PUT(request: Request) {
  return handleCollectionPut<Exam>(request, FILENAME, examUpdateSchema, "Invalid exam update payload.");
}

export async function DELETE(request: Request) {
  return handleCollectionDelete<Exam>(request, FILENAME, "Exam id is required.");
}
