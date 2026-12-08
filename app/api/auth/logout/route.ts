import { NextResponse } from "next/server";
import { checkCsrfAndContentType } from "@/lib/security/api-auth";
import { SESSION_COOKIE_NAME, shouldUseSecureCookie } from "@/lib/security/session";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const csrfError = checkCsrfAndContentType(request, false);
  if (csrfError) return csrfError;

  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    secure: shouldUseSecureCookie(request),
  });
  return response;
}
