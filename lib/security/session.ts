import crypto from "node:crypto";

export const SESSION_COOKIE_NAME = "lumina_session";
export const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 7; // 7 days

export type SessionScope = "workspace" | "admin";

export interface SessionPayload {
  scope: SessionScope;
  exp: number;
}

/**
 * Constant-time string comparison via SHA-256 digests to avoid length leaks.
 */
export function timingSafeEqualStr(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a).digest();
  const hashB = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function getConfiguredCredentials() {
  return {
    apiSecret: process.env.LUMINA_API_SECRET?.trim() || "",
    adminSecret: process.env.LUMINA_ADMIN_SECRET?.trim() || "",
    basicAuth: process.env.LUMINA_BASIC_AUTH?.trim() || "",
    sessionSecret: process.env.LUMINA_SESSION_SECRET?.trim() || "",
  };
}

export function isAuthConfigured(): boolean {
  const { apiSecret, adminSecret, basicAuth } = getConfiguredCredentials();
  return Boolean(apiSecret || adminSecret || basicAuth);
}

function getSessionSigningKey(): string {
  const { sessionSecret, adminSecret, apiSecret, basicAuth } = getConfiguredCredentials();
  return sessionSecret || adminSecret || apiSecret || basicAuth;
}

function signPayload(payloadB64: string, key: string): string {
  return crypto.createHmac("sha256", key).update(payloadB64).digest("base64url");
}

export function createSessionToken(
  scope: SessionScope,
  ttlSeconds = SESSION_MAX_AGE_SEC,
  nowMs = Date.now()
): string | null {
  const key = getSessionSigningKey();
  if (!key) return null;

  const payload: SessionPayload = {
    scope,
    exp: Math.floor(nowMs / 1000) + ttlSeconds,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf-8").toString("base64url");
  const sig = signPayload(payloadB64, key);
  return `${payloadB64}.${sig}`;
}

export function verifySessionToken(
  token: string | undefined | null,
  requiredScope: SessionScope = "workspace",
  nowMs = Date.now()
): SessionPayload | null {
  if (!token || !isAuthConfigured()) return null;
  const key = getSessionSigningKey();
  if (!key) return null;

  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0 || dotIdx === token.length - 1) return null;

  const payloadB64 = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  const expectedSig = signPayload(payloadB64, key);
  if (!timingSafeEqualStr(sig, expectedSig)) {
    return null;
  }

  try {
    const raw = Buffer.from(payloadB64, "base64url").toString("utf-8");
    const parsed = JSON.parse(raw) as Partial<SessionPayload>;
    if (
      (parsed.scope !== "workspace" && parsed.scope !== "admin") ||
      typeof parsed.exp !== "number" ||
      !Number.isFinite(parsed.exp)
    ) {
      return null;
    }
    if (parsed.exp <= Math.floor(nowMs / 1000)) {
      return null;
    }
    if (requiredScope === "admin" && parsed.scope !== "admin") {
      return null;
    }
    return { scope: parsed.scope, exp: parsed.exp };
  } catch {
    return null;
  }
}

export function parseCookieHeader(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(";");
  for (const pair of pairs) {
    const eqIdx = pair.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = pair.slice(0, eqIdx).trim();
    if (key === name) {
      const rawValue = pair.slice(eqIdx + 1).trim();
      try {
        return decodeURIComponent(rawValue);
      } catch {
        return rawValue;
      }
    }
  }
  return null;
}

export function isDeployedEnv(): boolean {
  const env: string | undefined = process.env.NODE_ENV;
  return env === "production" || env === "staging";
}

export function authenticateSecret(
  secret: string
): { ok: true; scope: SessionScope } | { ok: false; configured: boolean } {
  const { apiSecret, adminSecret, basicAuth } = getConfiguredCredentials();
  if (!apiSecret && !adminSecret && !basicAuth) {
    return { ok: false, configured: false };
  }

  const trimmed = secret.trim();
  if (!trimmed) {
    return { ok: false, configured: true };
  }

  if (adminSecret && timingSafeEqualStr(trimmed, adminSecret)) {
    return { ok: true, scope: "admin" };
  }
  if (apiSecret && timingSafeEqualStr(trimmed, apiSecret)) {
    return { ok: true, scope: "workspace" };
  }

  return { ok: false, configured: true };
}

export function authenticateBasicCredentials(
  username: string,
  password: string
): { ok: true; scope: SessionScope } | { ok: false; configured: boolean } {
  const { apiSecret, adminSecret, basicAuth } = getConfiguredCredentials();
  if (!basicAuth) {
    return { ok: false, configured: Boolean(apiSecret || adminSecret) };
  }

  const candidate = `${username}:${password}`;
  if (timingSafeEqualStr(candidate, basicAuth)) {
    return { ok: true, scope: "admin" };
  }

  return { ok: false, configured: true };
}

export function shouldUseSecureCookie(request: Request): boolean {
  const override = process.env.LUMINA_COOKIE_SECURE?.trim().toLowerCase();
  if (override === "true") return true;
  if (override === "false") return false;

  try {
    if (new URL(request.url).protocol === "https:") {
      return true;
    }
  } catch {
    // ignore malformed URL
  }

  if (process.env.LUMINA_TRUST_PROXY_HEADERS === "true") {
    const forwardedProto = request.headers
      .get("x-forwarded-proto")
      ?.split(",")[0]
      ?.trim()
      .toLowerCase();
    if (forwardedProto === "https") {
      return true;
    }
  }

  return false;
}
