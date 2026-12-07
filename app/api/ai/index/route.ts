import { NextResponse } from "next/server";
import { indexNotes } from "@/lib/ai/rag/vector-store";
import { guardMutationRequest } from "@/lib/security/api-auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const denied = guardMutationRequest(request, { expectJson: false });
  if (denied) return denied;

  try {
    const result = await indexNotes();
    if (result.error) {
      return NextResponse.json(
        { error: result.error, indexed: result.indexed, aiUnavailable: true },
        { status: 503 }
      );
    }
    return NextResponse.json({ indexed: result.indexed });
  } catch {
    return NextResponse.json({ error: "Failed to index notes." }, { status: 500 });
  }
}
