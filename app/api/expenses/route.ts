import crypto from "node:crypto";
import { z } from "zod";
import {
  handleCollectionDelete,
  handleCollectionGet,
  handleCollectionPost,
} from "@/server/collection-route";
import type { Expense } from "@/lib/types";

const FILENAME = "expenses.json";
export const runtime = "nodejs";

const expenseCreateSchema = z
  .object({
    description: z.string().trim().max(200).optional(),
    title: z.string().trim().max(200).optional(),
    amount: z.number().finite().positive().max(1_000_000),
    category: z.string().trim().min(1).max(60).default("General"),
    type: z.enum(["good", "bad"]).default("bad"),
    date: z.string().trim().max(40).optional(),
  })
  .refine(
    (d) => Boolean((d.description && d.description.trim()) || (d.title && d.title.trim())),
    { message: "Expense description or title is required." }
  );

export async function GET(request: Request) {
  return handleCollectionGet<Expense>(request, FILENAME);
}

export async function POST(request: Request) {
  return handleCollectionPost(request, FILENAME, expenseCreateSchema, "Invalid expense payload.", (data) => ({
    id: `exp-${crypto.randomUUID()}`,
    amount: data.amount,
    category: data.category,
    type: data.type,
    description: (data.description || data.title || "Expense").trim(),
    date: data.date && data.date.trim() ? data.date.trim() : new Date().toISOString(),
  }));
}

export async function DELETE(request: Request) {
  return handleCollectionDelete<Expense>(request, FILENAME, "Expense id is required.");
}
