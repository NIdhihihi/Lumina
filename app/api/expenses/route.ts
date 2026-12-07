import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJSON, writeJSON } from "../../../server/db";
import { guardMutationRequest, guardReadRequest } from "@/lib/security/api-auth";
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
  const denied = guardReadRequest(request);
  if (denied) return denied;

  const expenses = readJSON<Expense[]>(FILENAME, []);
  return NextResponse.json(expenses);
}

export async function POST(request: Request) {
  const denied = guardMutationRequest(request);
  if (denied) return denied;

  const rawBody = await request.json().catch(() => null);
  const parsed = expenseCreateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid expense payload." }, { status: 400 });
  }

  const expenses = readJSON<Expense[]>(FILENAME, []);
  const newExpense: Expense = {
    id: `exp-${crypto.randomUUID()}`,
    amount: parsed.data.amount,
    category: parsed.data.category,
    type: parsed.data.type,
    description: (parsed.data.description || parsed.data.title || "Expense").trim(),
    date: parsed.data.date && parsed.data.date.trim() ? parsed.data.date.trim() : new Date().toISOString(),
  };
  expenses.push(newExpense);
  writeJSON(FILENAME, expenses);
  return NextResponse.json(newExpense);
}

export async function DELETE(request: Request) {
  const denied = guardMutationRequest(request, { expectJson: false });
  if (denied) return denied;

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Expense id is required." }, { status: 400 });
  }

  let expenses = readJSON<Expense[]>(FILENAME, []);
  expenses = expenses.filter((e) => e.id !== id);
  writeJSON(FILENAME, expenses);
  return NextResponse.json({ success: true });
}
