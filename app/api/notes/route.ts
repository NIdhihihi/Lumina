import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJSON, writeJSON } from "../../../server/db";
import { indexNoteById, removeNoteVectors } from "@/lib/ai/rag/vector-store";
import { guardMutationRequest, guardReadRequest } from "@/lib/security/api-auth";
import type { Note } from "@/lib/types";

export const runtime = "nodejs";
const FILENAME = "notes.json";

const attachmentSchema = z.object({
  name: z.string().trim().min(1).max(200),
  textContent: z.string().max(500_000),
  approxPage: z.number().int().min(1).max(5000).optional(),
});

const noteCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  content: z.string().max(500_000).default(""),
  subjectId: z.string().trim().max(128).optional(),
  attachments: z.array(attachmentSchema).max(200).optional(),
});

const noteUpdateSchema = noteCreateSchema.extend({
  id: z.string().trim().min(1).max(128),
  createdAt: z.string().max(40).optional(),
});

export async function GET(request: Request) {
  const denied = guardReadRequest(request);
  if (denied) return denied;

  const notes = readJSON<Note[]>(FILENAME, []);
  return NextResponse.json(notes);
}

export async function POST(request: Request) {
  const denied = guardMutationRequest(request);
  if (denied) return denied;

  const rawBody = await request.json().catch(() => null);
  const parsed = noteCreateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid note payload." }, { status: 400 });
  }

  const notes = readJSON<Note[]>(FILENAME, []);
  const newNote: Note = {
    ...parsed.data,
    id: `note-${crypto.randomUUID()}`,
    createdAt: new Date().toISOString(),
  };
  notes.push(newNote);
  writeJSON(FILENAME, notes);
  await indexNoteById(newNote.id);
  return NextResponse.json(newNote);
}

export async function PUT(request: Request) {
  const denied = guardMutationRequest(request);
  if (denied) return denied;

  const rawBody = await request.json().catch(() => null);
  const parsed = noteUpdateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid note update payload." }, { status: 400 });
  }

  let notes = readJSON<Note[]>(FILENAME, []);
  notes = notes.map((n) => (n.id === parsed.data.id ? parsed.data : n));
  writeJSON(FILENAME, notes);
  await indexNoteById(parsed.data.id);
  return NextResponse.json(parsed.data);
}

export async function DELETE(request: Request) {
  const denied = guardMutationRequest(request, { expectJson: false });
  if (denied) return denied;

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Note id is required." }, { status: 400 });
  }

  let notes = readJSON<Note[]>(FILENAME, []);
  notes = notes.filter((n) => n.id !== id);
  writeJSON(FILENAME, notes);
  await removeNoteVectors(id);
  return NextResponse.json({ success: true });
}
