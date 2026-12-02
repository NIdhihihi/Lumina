import crypto from "node:crypto";

export interface AuthCheckResult {
  ok: boolean;
  status?: number;
  error?: string;
  headers?: HeadersInit;
}

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const rateLimitStore = new Map<string, RateLimitEntry>();
const MAX_RATE_LIMIT_KEYS = 2000;
const SWEEP_INTERVAL_MS = 60_000;
let lastSweepAt = 0;
let earliestExpiry = Infinity;

/**
 * Constant-time string comparison via SHA-256 digests to avoid length leaks.
 */
export function timingSafeEqualStr(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a).digest();
  const hashB = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function checkBearerOrHeaderSecret(request: Request, expectedSecret: string): boolean {
  const headerSecret = request.headers.get("x-lumina-secret")?.trim() || "";
  if (headerSecret && timingSafeEqualStr(headerSecret, expectedSecret)) {
    return true;
  }

  const authHeader = request.headers.get("authorization") || "";
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token && timingSafeEqualStr(token, expectedSecret)) {
      return true;
    }
  }

  return false;
}

function checkBasicAuthHeader(request: Request, expectedCredentials: string): boolean {
  const authHeader = request.headers.get("authorization") || "";
  if (!authHeader.toLowerCase().startsWith("basic ")) {
    return false;
  }

  const encoded = authHeader.slice(6).trim();
  if (!encoded) return false;

  const decoded = Buffer.from(encoded, "base64").toString("utf-8");
  return timingSafeEqualStr(decoded, expectedCredentials);
}

function verifySecretOrBasicAuth(
  request: Request,
  secretEnvValue: string | undefined,
  basicEnvValue: string | undefined,
  missingMessage: string,
  requireConfiguredCredentials: boolean
): AuthCheckResult {
  const secret = secretEnvValue?.trim() || "";
  const basic = basicEnvValue?.trim() || "";

  if (secret && checkBearerOrHeaderSecret(request, secret)) {
    return { ok: true };
  }

  if (basic && checkBasicAuthHeader(request, basic)) {
    return { ok: true };
  }

  if (basic) {
    return {
      ok: false,
      status: 401,
      error: "Authentication required.",
      headers: { "WWW-Authenticate": 'Basic realm="Lumina"' },
    };
  }

  if (secret) {
    return {
      ok: false,
      status: 401,
      error: "Unauthorized: invalid or missing credentials.",
    };
  }

  if (requireConfiguredCredentials) {
    return {
      ok: false,
      status: 403,
      error: missingMessage,
    };
  }

  return { ok: true };
}

export function checkResetAuth(request: Request): AuthCheckResult {
  return verifySecretOrBasicAuth(
    request,
    process.env.LUMINA_ADMIN_SECRET,
    process.env.LUMINA_BASIC_AUTH,
    "Reset endpoint requires LUMINA_ADMIN_SECRET or LUMINA_BASIC_AUTH outside development.",
    process.env.NODE_ENV !== "development"
  );
}

export function checkChatAuth(request: Request): AuthCheckResult {
  const hasPaidKey = Boolean(process.env.AI_API_KEY?.trim());
  return verifySecretOrBasicAuth(
    request,
    process.env.LUMINA_API_SECRET?.trim() || process.env.LUMINA_ADMIN_SECRET,
    process.env.LUMINA_BASIC_AUTH,
    "Chat endpoint requires LUMINA_API_SECRET or LUMINA_BASIC_AUTH outside development when AI_API_KEY is configured.",
    hasPaidKey && process.env.NODE_ENV !== "development"
  );
}

export function getClientIp(request: Request): string {
  // Prefer single-value proxy headers over client-modifiable left-most XFF entries
  const proxyIp =
    request.headers.get("cf-connecting-ip")?.trim() ||
    request.headers.get("x-vercel-forwarded-for")?.split(",").pop()?.trim() ||
    request.headers.get("fly-client-ip")?.trim() ||
    request.headers.get("x-real-ip")?.trim();
  if (proxyIp) {
    return proxyIp;
  }

  // When a reverse proxy appends the peer address, the right-most entry is proxy-added
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded.split(",").map((p) => p.trim()).filter(Boolean);
    if (parts.length > 0) {
      return parts[parts.length - 1];
    }
  }

  return "local";
}

function sweepExpiredEntries(now: number): void {
  lastSweepAt = now;
  let nextEarliest = Infinity;
  for (const [k, entry] of rateLimitStore.entries()) {
    if (entry.resetAt <= now) {
      rateLimitStore.delete(k);
    } else if (entry.resetAt < nextEarliest) {
      nextEarliest = entry.resetAt;
    }
  }
  earliestExpiry = nextEarliest;
}

export function checkRateLimit(
  key: string,
  maxRequests = 20,
  windowMs = 60_000,
  now = Date.now()
): { allowed: true } | { allowed: false; retryAfterSec: number } {
  if (now >= earliestExpiry && now - lastSweepAt >= SWEEP_INTERVAL_MS) {
    sweepExpiredEntries(now);
  }

  const existing = rateLimitStore.get(key);
  if (!existing || existing.resetAt <= now) {
    if (!existing && rateLimitStore.size >= MAX_RATE_LIMIT_KEYS) {
      // Skip scanning 2000 live windows if nothing can have expired yet
      if (now >= earliestExpiry) {
        sweepExpiredEntries(now);
      }
      if (rateLimitStore.size >= MAX_RATE_LIMIT_KEYS) {
        const retryMs = Number.isFinite(earliestExpiry)
          ? Math.max(0, earliestExpiry - now)
          : windowMs;
        return {
          allowed: false,
          retryAfterSec: Math.max(1, Math.ceil(retryMs / 1000)),
        };
      }
    }
    const resetAt = now + windowMs;
    if (resetAt < earliestExpiry) {
      earliestExpiry = resetAt;
    }
    rateLimitStore.set(key, { count: 1, resetAt });
    return { allowed: true };
  }

  if (existing.count >= maxRequests) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  existing.count += 1;
  return { allowed: true };
}

export function resetRateLimitStoreForTests(): void {
  rateLimitStore.clear();
  lastSweepAt = 0;
  earliestExpiry = Infinity;
}
