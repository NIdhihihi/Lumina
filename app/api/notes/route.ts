import crypto from "node:crypto";
import { z } from "zod";
import {
  handleCollectionDelete,
  handleCollectionGet,
  handleCollectionPost,
} from "@/server/collection-route";
import { indexNoteById, removeNoteVectors } from "@/lib/ai/rag/vector-store";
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

export async function GET(request: Request) {
  return handleCollectionGet<Note>(request, FILENAME);
}

export async function POST(request: Request) {
  return handleCollectionPost(
    request,
    FILENAME,
    noteCreateSchema,
    "Invalid note payload.",
    (data): Note => ({
      ...data,
      id: `note-${crypto.randomUUID()}`,
      createdAt: new Date().toISOString(),
    }),
    async (note) => {
      await indexNoteById(note.id);
    }
  );
}

export async function DELETE(request: Request) {
  return handleCollectionDelete<Note>(request, FILENAME, "Note id is required.", async (id) => {
    await removeNoteVectors(id);
  });
}
