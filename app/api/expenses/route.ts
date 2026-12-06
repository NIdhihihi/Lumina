import { NextResponse } from 'next/server';
import { readJSON, writeJSON } from '../../../server/db';
import type { Expense } from '@/lib/types';

const FILENAME = 'expenses.json';
export const runtime = "nodejs";
export async function GET() {
  const expenses = readJSON<Expense[]>(FILENAME, []);
  return NextResponse.json(expenses);
}

export async function POST(request: Request) {
  const expense = (await request.json()) as Partial<Expense>;
  const expenses = readJSON<Expense[]>(FILENAME, []);
  const newExpense: Expense = {
    amount: expense.amount ?? 0,
    category: expense.category ?? "General",
    type: expense.type ?? "bad",
    description: expense.description ?? "",
    ...expense,
    id: Date.now().toString(),
    date: new Date().toISOString(),
  };
  expenses.push(newExpense);
  writeJSON(FILENAME, expenses);
  return NextResponse.json(newExpense);
}

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id');
  let expenses = readJSON<Expense[]>(FILENAME, []);
  expenses = expenses.filter((e) => e.id !== id);
  writeJSON(FILENAME, expenses);
  return NextResponse.json({ success: true });
}
