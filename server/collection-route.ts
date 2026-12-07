import { NextResponse } from "next/server";
import type { z } from "zod";
import { readJSON, withFileLock, writeJSON } from "@/server/db";
import { guardMutationRequest, guardReadRequest } from "@/lib/security/api-auth";

export async function parseJsonWithSchema<T>(
  request: Request,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  errorMessage: string
): Promise<{ ok: true; data: T } | { ok: false; response: NextResponse }> {
  const rawBody = await request.json().catch(() => null);
  const parsed = schema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      ok: false,
      response: NextResponse.json({ error: errorMessage }, { status: 400 }),
    };
  }
  return { ok: true, data: parsed.data };
}

export function handleCollectionGet<T>(request: Request, filename: string): NextResponse {
  const denied = guardReadRequest(request);
  if (denied) return denied;
  return NextResponse.json(readJSON<T[]>(filename, []));
}

export async function handleCollectionPost<TInput, TItem>(
  request: Request,
  filename: string,
  schema: z.ZodType<TInput, z.ZodTypeDef, unknown>,
  invalidMessage: string,
  buildItem: (input: TInput) => TItem,
  afterCreate?: (item: TItem) => Promise<void>
): Promise<NextResponse> {
  const denied = guardMutationRequest(request);
  if (denied) return denied;

  const parsed = await parseJsonWithSchema(request, schema, invalidMessage);
  if (!parsed.ok) return parsed.response;

  const newItem = buildItem(parsed.data);
  await withFileLock(filename, async () => {
    const items = readJSON<TItem[]>(filename, []);
    items.push(newItem);
    writeJSON(filename, items);
  });

  if (afterCreate) {
    await afterCreate(newItem);
  }
  return NextResponse.json(newItem);
}

export async function handleCollectionPut<T extends { id: string }>(
  request: Request,
  filename: string,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  invalidMessage: string,
  afterSave?: (item: T) => Promise<void>
): Promise<NextResponse> {
  const denied = guardMutationRequest(request);
  if (denied) return denied;

  const parsed = await parseJsonWithSchema(request, schema, invalidMessage);
  if (!parsed.ok) return parsed.response;

  await withFileLock(filename, async () => {
    const items = readJSON<T[]>(filename, []);
    writeJSON(
      filename,
      items.map((item) => (item.id === parsed.data.id ? parsed.data : item))
    );
  });

  if (afterSave) {
    await afterSave(parsed.data);
  }
  return NextResponse.json(parsed.data);
}

export async function handleCollectionDelete<T extends { id: string }>(
  request: Request,
  filename: string,
  missingIdMessage: string,
  afterDelete?: (id: string) => Promise<void>
): Promise<NextResponse> {
  const denied = guardMutationRequest(request, { expectJson: false });
  if (denied) return denied;

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: missingIdMessage }, { status: 400 });
  }

  await withFileLock(filename, async () => {
    const items = readJSON<T[]>(filename, []);
    writeJSON(
      filename,
      items.filter((item) => item.id !== id)
    );
  });

  if (afterDelete) {
    await afterDelete(id);
  }
  return NextResponse.json({ success: true });
}
