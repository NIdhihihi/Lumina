import { NextResponse } from "next/server";
import { z } from "zod";
import { checkCsrfAndContentType, checkRateLimit, getClientIp } from "@/lib/security/api-auth";
import {
  authenticateBasicCredentials,
  authenticateSecret,
  createSessionToken,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SEC,
  shouldUseSecureCookie,
} from "@/lib/security/session";

export const runtime = "nodejs";

const loginSchema = z.union([
  z.object({ secret: z.string().min(1).max(512) }),
  z.object({
    username: z.string().min(1).max(128),
    password: z.string().min(1).max(512),
  }),
]);

export async function POST(request: Request) {
  const csrfError = checkCsrfAndContentType(request, true);
  if (csrfError) return csrfError;

  const clientIp = getClientIp(request);
  const limit = checkRateLimit(`auth-login:${clientIp}`, 10, 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many login attempts. Please wait and try again." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
    );
  }

  const rawBody = await request.json().catch(() => null);
  const parsed = loginSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Please provide valid sign-in credentials." }, { status: 400 });
  }

  const authResult =
    "secret" in parsed.data
      ? authenticateSecret(parsed.data.secret)
      : authenticateBasicCredentials(parsed.data.username, parsed.data.password);

  if (!authResult.ok) {
    if (!authResult.configured) {
      return NextResponse.json(
        {
          error:
            "Authentication is not configured on the server. Set LUMINA_API_SECRET, LUMINA_ADMIN_SECRET, or LUMINA_BASIC_AUTH.",
        },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: "Invalid credentials." }, { status: 401 });
  }

  const token = createSessionToken(authResult.scope);
  if (!token) {
    return NextResponse.json({ error: "Failed to create session." }, { status: 500 });
  }

  const response = NextResponse.json({ ok: true, scope: authResult.scope });
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SEC,
    secure: shouldUseSecureCookie(request),
  });
  return response;
}
