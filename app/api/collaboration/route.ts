import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJSON, writeJSON } from "@/server/db";

export const runtime = "nodejs";
const FILENAME = "collaboration.json";

const gateNodeSchema = z.object({
  id: z.string().min(1),
  type: z.enum(["AND", "OR", "NOT", "XOR", "NAND"]),
  x: z.number().finite(),
  y: z.number().finite(),
  label: z.string(),
  color: z.string().min(1),
});

const pasteboardSnippetSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  language: z.string().min(1),
  code: z.string(),
  lastEditedBy: z.string().min(1),
  updatedAt: z.string().optional(),
  isPinned: z.boolean().optional(),
});

const chatMessagePayloadSchema = z.object({
  id: z.string().min(1).optional(),
  senderId: z.string().min(1),
  senderName: z.string().min(1),
  senderAvatar: z.string().min(1),
  content: z.string().min(1),
  pinnedType: z.enum(["code", "whiteboard"]).nullable().optional(),
  pinnedTitle: z.string().optional(),
});

const chatMessageRecordSchema = chatMessagePayloadSchema.extend({
  id: z.string().min(1),
  timestamp: z.string(),
});

export type ChatMessagePayload = z.infer<typeof chatMessagePayloadSchema>;
export type ChatMessageRecord = z.infer<typeof chatMessageRecordSchema>;

export interface MutationReceipt {
  id: string;
  board: "whiteboardVersion" | "pasteboardVersion";
  version: number;
  createdAt?: number;
  announcementMessage?: ChatMessageRecord;
}

export interface CollaborationState {
  version: number;
  whiteboardVersion: number;
  pasteboardVersion: number;
  messages: ChatMessageRecord[];
  whiteboardElements: z.infer<typeof gateNodeSchema>[];
  pinnedSnippet: z.infer<typeof pasteboardSnippetSchema> | null;
  recentMutations: MutationReceipt[];
}

const DEFAULT_STATE: CollaborationState = {
  version: 1,
  whiteboardVersion: 1,
  pasteboardVersion: 1,
  messages: [],
  whiteboardElements: [],
  pinnedSnippet: null,
  recentMutations: [],
};

const announcementSchema = chatMessagePayloadSchema.optional();
const mutationIdSchema = z.string().min(1).max(128).optional();

const collaborationRequestSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("send_message"),
    payload: chatMessagePayloadSchema,
  }),
  z.object({
    action: z.literal("update_whiteboard"),
    expectedVersion: z.number().int().positive(),
    mutationId: mutationIdSchema,
    payload: z.object({
      elements: z.array(gateNodeSchema),
    }),
    announcement: announcementSchema,
  }),
  z.object({
    action: z.literal("update_pasteboard"),
    expectedVersion: z.number().int().positive(),
    mutationId: mutationIdSchema,
    payload: pasteboardSnippetSchema,
    announcement: announcementSchema,
  }),
]);

function normalizePositiveInt(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1
    ? value
    : fallback;
}

function pruneReceipts(receipts: MutationReceipt[]): MutationReceipt[] {
  const cutoff = Date.now() - 15 * 60 * 1000;
  const byBoard: Record<"whiteboardVersion" | "pasteboardVersion", MutationReceipt[]> = {
    whiteboardVersion: [],
    pasteboardVersion: [],
  };
  for (const r of receipts) {
    byBoard[r.board].push(r);
  }
  const keepBoard = (list: MutationReceipt[]) => {
    const recentStart = Math.max(0, list.length - 20);
    return list
      .filter((r, idx) => idx >= recentStart || (typeof r.createdAt === "number" && r.createdAt >= cutoff))
      .slice(-200);
  };
  return [...keepBoard(byBoard.whiteboardVersion), ...keepBoard(byBoard.pasteboardVersion)];
}

function normalizeState(raw: Partial<CollaborationState>): CollaborationState {
  const baseVersion = normalizePositiveInt(raw.version, 1);
  const parsedGates = Array.isArray(raw.whiteboardElements)
    ? raw.whiteboardElements
        .map((g) => gateNodeSchema.safeParse(g))
        .filter((r): r is z.SafeParseSuccess<z.infer<typeof gateNodeSchema>> => r.success)
        .map((r) => r.data)
    : [];
  const parsedSnippet = raw.pinnedSnippet
    ? pasteboardSnippetSchema.safeParse(raw.pinnedSnippet)
    : null;

  const recentMutations = Array.isArray(raw.recentMutations)
    ? pruneReceipts(
        raw.recentMutations.filter(
          (r): r is MutationReceipt =>
            typeof r === "object" &&
            r !== null &&
            typeof r.id === "string" &&
            (r.board === "whiteboardVersion" || r.board === "pasteboardVersion") &&
            typeof r.version === "number" &&
            Number.isSafeInteger(r.version) &&
            r.version >= 1
        )
      )
    : [];

  const parsedMessages = Array.isArray(raw.messages)
    ? raw.messages
        .map((m) => chatMessageRecordSchema.safeParse(m))
        .filter((r): r is z.SafeParseSuccess<ChatMessageRecord> => r.success)
        .map((r) => r.data)
    : [];

  return {
    version: baseVersion,
    whiteboardVersion: normalizePositiveInt(raw.whiteboardVersion, baseVersion),
    pasteboardVersion: normalizePositiveInt(raw.pasteboardVersion, baseVersion),
    messages: parsedMessages,
    whiteboardElements: parsedGates,
    pinnedSnippet: parsedSnippet?.success ? parsedSnippet.data : null,
    recentMutations,
  };
}

function upsertMessage(
  data: CollaborationState,
  payload: ChatMessagePayload
): { message: ChatMessageRecord; inserted: boolean } {
  const suppliedId =
    typeof payload.id === "string" && payload.id.length > 0 ? payload.id : null;
  if (suppliedId) {
    const existing = data.messages.find((m) => m.id === suppliedId);
    if (existing) {
      return { message: existing, inserted: false };
    }
  }

  const message: ChatMessageRecord = {
    ...payload,
    id: suppliedId ?? `msg-${crypto.randomUUID()}`,
    timestamp: new Date().toISOString(),
  };
  data.messages.push(message);
  return { message, inserted: true };
}

function applyVersionedUpdate(
  data: CollaborationState,
  versionKey: "whiteboardVersion" | "pasteboardVersion",
  expectedVersion: number,
  label: string,
  mutationId: string | undefined,
  announcement: ChatMessagePayload | undefined,
  boardFieldKey: "whiteboardElements" | "pinnedSnippet",
  apply: () => void
) {
  if (mutationId) {
    const existingReceipt = data.recentMutations.find(
      (r) => r.id === mutationId && r.board === versionKey
    );
    if (existingReceipt) {
      return NextResponse.json({
        success: true,
        [boardFieldKey]: data[boardFieldKey],
        ...(existingReceipt.announcementMessage
          ? { announcementMessage: existingReceipt.announcementMessage }
          : {}),
        committedVersion: existingReceipt.version,
        version: data.version,
        whiteboardVersion: data.whiteboardVersion,
        pasteboardVersion: data.pasteboardVersion,
      });
    }
  }

  if (expectedVersion !== data[versionKey]) {
    return NextResponse.json(
      {
        error: `${label} was updated by another session. Choose whether to load remote changes or keep your draft.`,
        conflict: true,
        latest: data,
      },
      { status: 409 }
    );
  }

  apply();
  data[versionKey] += 1;
  data.version = data.whiteboardVersion + data.pasteboardVersion - 1;

  const announcementMessage = announcement
    ? upsertMessage(data, announcement).message
    : undefined;

  if (mutationId) {
    data.recentMutations = pruneReceipts([
      ...data.recentMutations,
      {
        id: mutationId,
        board: versionKey,
        version: data[versionKey],
        createdAt: Date.now(),
        ...(announcementMessage ? { announcementMessage } : {}),
      },
    ]);
  }

  writeJSON(FILENAME, data);
  return NextResponse.json({
    success: true,
    [boardFieldKey]: data[boardFieldKey],
    ...(announcementMessage ? { announcementMessage } : {}),
    committedVersion: data[versionKey],
    version: data.version,
    whiteboardVersion: data.whiteboardVersion,
    pasteboardVersion: data.pasteboardVersion,
  });
}

export async function GET() {
  const data = normalizeState(readJSON<Partial<CollaborationState>>(FILENAME, DEFAULT_STATE));
  return NextResponse.json(data);
}

export async function POST(request: Request) {
  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = collaborationRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid collaboration request payload." },
        { status: 400 }
      );
    }

    const data = normalizeState(readJSON<Partial<CollaborationState>>(FILENAME, DEFAULT_STATE));
    const input = parsed.data;

    switch (input.action) {
      case "send_message": {
        const { message, inserted } = upsertMessage(data, input.payload);
        if (inserted) {
          writeJSON(FILENAME, data);
        }
        return NextResponse.json({
          success: true,
          message,
          version: data.version,
        });
      }

      case "update_whiteboard":
        return applyVersionedUpdate(
          data,
          "whiteboardVersion",
          input.expectedVersion,
          "Whiteboard",
          input.mutationId,
          input.announcement,
          "whiteboardElements",
          () => {
            data.whiteboardElements = input.payload.elements;
          }
        );

      case "update_pasteboard":
        return applyVersionedUpdate(
          data,
          "pasteboardVersion",
          input.expectedVersion,
          "Pasteboard",
          input.mutationId,
          input.announcement,
          "pinnedSnippet",
          () => {
            data.pinnedSnippet = {
              ...input.payload,
              updatedAt: new Date().toISOString(),
              isPinned: true,
            };
          }
        );
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Error updating collaboration state";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
