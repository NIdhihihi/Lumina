import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readJSON, writeJSON } from "@/server/db";
import { guardMutationRequest, guardReadRequest } from "@/lib/security/api-auth";

export const runtime = "nodejs";
const FILENAME = "collaboration.json";
const MAX_MESSAGES = 500;

const gateNodeSchema = z.object({
  id: z.string().min(1).max(128),
  type: z.enum(["AND", "OR", "NOT", "XOR", "NAND"]),
  x: z.number().finite(),
  y: z.number().finite(),
  label: z.string().max(200),
  color: z.string().min(1).max(32),
});

const pasteboardSnippetSchema = z.object({
  id: z.string().min(1).max(128),
  title: z.string().max(200),
  language: z.string().min(1).max(40),
  code: z.string().max(100_000),
  lastEditedBy: z.string().min(1).max(80),
  updatedAt: z.string().max(40).optional(),
  isPinned: z.boolean().optional(),
});

const chatMessagePayloadSchema = z.object({
  id: z.string().min(1).max(128).optional(),
  senderId: z.string().min(1).max(80),
  senderName: z.string().min(1).max(80),
  senderAvatar: z.string().min(1).max(32),
  content: z.string().min(1).max(4000),
  pinnedType: z.enum(["code", "whiteboard"]).nullable().optional(),
  pinnedTitle: z.string().max(200).optional(),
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
      elements: z.array(gateNodeSchema).max(200),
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
  if (data.messages.length > MAX_MESSAGES) {
    data.messages = data.messages.slice(-MAX_MESSAGES);
  }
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

export async function GET(request: Request) {
  const denied = guardReadRequest(request);
  if (denied) return denied;

  const data = normalizeState(readJSON<Partial<CollaborationState>>(FILENAME, DEFAULT_STATE));
  return NextResponse.json(data);
}

export async function POST(request: Request) {
  const denied = guardMutationRequest(request);
  if (denied) return denied;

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
  } catch {
    return NextResponse.json({ error: "Error updating collaboration state." }, { status: 500 });
  }
}
