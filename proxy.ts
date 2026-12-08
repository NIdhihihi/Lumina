import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { checkBasicAuthHeader } from "@/lib/security/api-auth";
import {
  isDeployedEnv,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/security/session";

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const sessionCookie = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const hasValidSession = Boolean(verifySessionToken(sessionCookie, "workspace"));
  const basicCreds = process.env.LUMINA_BASIC_AUTH?.trim() || "";
  const hasBasicAuth = Boolean(basicCreds && checkBasicAuthHeader(request, basicCreds));

  if (pathname === "/login") {
    if (hasValidSession) {
      return NextResponse.redirect(new URL("/", request.url));
    }
    return NextResponse.next();
  }

  if (isDeployedEnv() && !hasValidSession && !hasBasicAuth) {
    const loginUrl = new URL("/login", request.url);
    const targetPath = `${pathname}${search}`;
    if (targetPath && targetPath !== "/") {
      loginUrl.searchParams.set("next", targetPath);
    }
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|workers|icon\\.svg|favicon\\.ico).*)"],
};
