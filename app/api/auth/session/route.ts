import { NextResponse } from "next/server";
import {
  isAuthConfigured,
  isDeployedEnv,
  parseCookieHeader,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/security/session";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const cookieToken = parseCookieHeader(request.headers.get("cookie"), SESSION_COOKIE_NAME);
  const session = verifySessionToken(cookieToken, "workspace");

  return NextResponse.json({
    authenticated: Boolean(session),
    scope: session?.scope ?? null,
    authRequired: isDeployedEnv(),
    credentialsConfigured: isAuthConfigured(),
  });
}
