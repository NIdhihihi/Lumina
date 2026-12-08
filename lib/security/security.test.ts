import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { isBlockedIp, validatePublicHttpsUrl, fetchSafeText } from "./safe-fetch";
import {
  checkRateLimit,
  checkResetAuth,
  checkChatAuth,
  getClientIp,
  resetRateLimitStoreForTests,
} from "./api-auth";
import { createSessionToken, verifySessionToken } from "./session";

describe("P0 SSRF URL & IP Guard", () => {
  it("blocks private, loopback, metadata, IPv4-mapped, and embedded IPv6 addresses", () => {
    expect(isBlockedIp("127.0.0.1")).toBe(true);
    expect(isBlockedIp("10.0.0.5")).toBe(true);
    expect(isBlockedIp("172.16.0.1")).toBe(true);
    expect(isBlockedIp("192.168.1.10")).toBe(true);
    expect(isBlockedIp("169.254.169.254")).toBe(true);
    expect(isBlockedIp("::1")).toBe(true);
    expect(isBlockedIp("fe80::1")).toBe(true);
    expect(isBlockedIp("::ffff:127.0.0.1")).toBe(true);
    expect(isBlockedIp("::ffff:7f00:1")).toBe(true);
    // IPv4-embedding IPv6 ranges (NAT64, IPv4-compatible, 6to4, Teredo)
    expect(isBlockedIp("64:ff9b::a9fe:a9fe")).toBe(true);
    expect(isBlockedIp("::7f00:1")).toBe(true);
    expect(isBlockedIp("2002:7f00:0001::")).toBe(true);
    expect(isBlockedIp("2001:0::1")).toBe(true);
    expect(isBlockedIp("2001:1::1")).toBe(true);
    expect(isBlockedIp("3fff::1")).toBe(true);

    expect(isBlockedIp("192.88.99.2")).toBe(true);
    expect(isBlockedIp("198.51.100.1")).toBe(true);
    expect(isBlockedIp("203.0.113.1")).toBe(true);
    expect(isBlockedIp("198.51.101.1")).toBe(false);
    expect(isBlockedIp("203.0.114.1")).toBe(false);
    expect(isBlockedIp("93.184.216.34")).toBe(false);
    expect(isBlockedIp("2606:2800:220:1:248:1893:25c8:1946")).toBe(false);
  });

  it("enforces HTTPS-only, blocks internal DNS resolutions, defeats DNS rebinding, and enforces total deadline", async () => {
    await expect(validatePublicHttpsUrl("http://moodle.example.edu/cal.ics")).rejects.toThrow(/HTTPS/i);
    await expect(validatePublicHttpsUrl("https://localhost/cal.ics")).rejects.toThrow(/Local or internal/i);
    await expect(validatePublicHttpsUrl("https://printer.local./cal.ics")).rejects.toThrow(/Local or internal/i);
    await expect(validatePublicHttpsUrl("https://169.254.169.254/latest/meta-data")).rejects.toThrow(/Blocked/i);

    const internalLookup = async () => [{ address: "10.0.1.25", family: 4 }];
    await expect(
      validatePublicHttpsUrl("https://intranet.college.edu/cal.ics", internalLookup)
    ).rejects.toThrow(/blocked/i);

    const publicLookup = async () => [{ address: "93.184.216.34", family: 4 }];
    const validated = await validatePublicHttpsUrl("https://moodle.college.edu/cal.ics", publicLookup);
    expect(validated.hostname).toBe("moodle.college.edu");

    // Simulate DNS rebinding: initial preflight sees public IP, socket lookup sees loopback
    let callCount = 0;
    const rebindingLookup = async () => {
      callCount += 1;
      return callCount === 1
        ? [{ address: "93.184.216.34", family: 4 }]
        : [{ address: "127.0.0.1", family: 4 }];
    };
    await expect(
      fetchSafeText("https://rebind.attacker.example/cal.ics", { lookupFn: rebindingLookup })
    ).rejects.toThrow(/blocked/i);

    const slowLookup = () =>
      new Promise<{ address: string; family: number }[]>((res) =>
        setTimeout(() => res([{ address: "93.184.216.34", family: 4 }]), 100)
      );
    await expect(
      fetchSafeText("https://slow.example/cal.ics", { timeoutMs: 25, lookupFn: slowLookup })
    ).rejects.toThrow(/timed out/i);
  });
});

describe("P0 Auth & Rate Limiting", () => {
  beforeEach(() => {
    resetRateLimitStoreForTests();
    vi.stubEnv("LUMINA_ADMIN_SECRET", "");
    vi.stubEnv("LUMINA_API_SECRET", "");
    vi.stubEnv("LUMINA_BASIC_AUTH", "");
    vi.stubEnv("AI_API_KEY", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("enforces fixed-window rate limits per client and derives proxy-safe IP", () => {
    const t0 = 100_000;
    expect(checkRateLimit("ai-chat:1.2.3.4", 2, 60_000, t0).allowed).toBe(true);
    expect(checkRateLimit("ai-chat:1.2.3.4", 2, 60_000, t0 + 100).allowed).toBe(true);
    const blocked = checkRateLimit("ai-chat:1.2.3.4", 2, 60_000, t0 + 200);
    expect(blocked.allowed).toBe(false);
    expect(checkRateLimit("ai-chat:1.2.3.4", 2, 60_000, t0 + 60_001).allowed).toBe(true);

    // Spoofed left-most x-forwarded-for should not bypass right-most proxy IP
    const spoofedReq = new Request("http://localhost/api/ai/chat", {
      headers: { "x-forwarded-for": "9.9.9.9, 198.51.100.42" },
    });
    expect(getClientIp(spoofedReq)).toBe("198.51.100.42");

    // Existing live client stays blocked even after 1,998 additional distinct keys fill the 2000-slot store
    expect(checkRateLimit("blocked-client", 1, 60_000, t0 + 100_000).allowed).toBe(true);
    expect(checkRateLimit("blocked-client", 1, 60_000, t0 + 100_050).allowed).toBe(false);
    for (let i = 0; i < 1998; i++) {
      expect(checkRateLimit(`flood-${i}`, 1, 60_000, t0 + 100_100).allowed).toBe(true);
    }
    const overflow = checkRateLimit("flood-overflow", 1, 60_000, t0 + 120_000);
    expect(overflow.allowed).toBe(false);
    if (!overflow.allowed) {
      // Earliest window (ai-chat:1.2.3.4) expires at t0 + 120_001 -> 1ms left -> retryAfterSec === 1
      expect(overflow.retryAfterSec).toBe(1);
    }
    expect(checkRateLimit("blocked-client", 1, 60_000, t0 + 120_000).allowed).toBe(false);
  });

  it("verifies LUMINA_ADMIN_SECRET, LUMINA_API_SECRET, and production gating", () => {
    vi.stubEnv("LUMINA_ADMIN_SECRET", "top-secret-reset");
    const badReq = new Request("http://localhost/api/reset", { method: "POST" });
    expect(checkResetAuth(badReq).ok).toBe(false);

    const goodReq = new Request("http://localhost/api/reset", {
      method: "POST",
      headers: { "x-lumina-secret": "top-secret-reset" },
    });
    expect(checkResetAuth(goodReq).ok).toBe(true);

    // Without credentials, reset is refused outside development (e.g., production/staging/test)
    vi.stubEnv("LUMINA_ADMIN_SECRET", "");
    vi.stubEnv("NODE_ENV", "production");
    expect(checkResetAuth(badReq).ok).toBe(false);
    vi.stubEnv("NODE_ENV", "staging");
    expect(checkResetAuth(badReq).ok).toBe(false);
    vi.stubEnv("NODE_ENV", "development");
    expect(checkResetAuth(badReq).ok).toBe(true);

    vi.stubEnv("LUMINA_API_SECRET", "chat-secret");
    expect(checkChatAuth(new Request("http://localhost/api/ai/chat", { method: "POST" })).ok).toBe(false);
    expect(
      checkChatAuth(
        new Request("http://localhost/api/ai/chat", {
          method: "POST",
          headers: { Authorization: "Bearer chat-secret" },
        })
      ).ok
    ).toBe(true);

    // Blank LUMINA_API_SECRET falls back cleanly to LUMINA_ADMIN_SECRET
    vi.stubEnv("LUMINA_API_SECRET", "   ");
    vi.stubEnv("LUMINA_ADMIN_SECRET", "fallback-admin-secret");
    expect(
      checkChatAuth(
        new Request("http://localhost/api/ai/chat", {
          method: "POST",
          headers: { Authorization: "Bearer fallback-admin-secret" },
        })
      ).ok
    ).toBe(true);

    // Paid AI_API_KEY requires credentials in staging and production, open only in development
    vi.stubEnv("LUMINA_API_SECRET", "");
    vi.stubEnv("LUMINA_ADMIN_SECRET", "");
    vi.stubEnv("AI_API_KEY", "sk-test-key");
    vi.stubEnv("NODE_ENV", "staging");
    expect(checkChatAuth(new Request("http://localhost/api/ai/chat", { method: "POST" })).ok).toBe(false);
    vi.stubEnv("NODE_ENV", "production");
    expect(checkChatAuth(new Request("http://localhost/api/ai/chat", { method: "POST" })).ok).toBe(false);
    vi.stubEnv("NODE_ENV", "development");
    expect(checkChatAuth(new Request("http://localhost/api/ai/chat", { method: "POST" })).ok).toBe(true);
  });

  it("creates and verifies HMAC-signed session tokens with strict scope and expiry checks", () => {
    vi.stubEnv("LUMINA_API_SECRET", "workspace-pass");
    vi.stubEnv("LUMINA_ADMIN_SECRET", "admin-pass");
    vi.stubEnv("LUMINA_SESSION_SECRET", "dedicated-hmac-key");

    const nowMs = 1_700_000_000_000;
    const wsToken = createSessionToken("workspace", 300, nowMs);
    expect(wsToken).toBeTruthy();

    expect(verifySessionToken(wsToken, "workspace", nowMs + 1000)?.scope).toBe("workspace");
    expect(verifySessionToken(wsToken, "admin", nowMs + 1000)).toBeNull();
    expect(verifySessionToken(wsToken, "workspace", nowMs + 301_000)).toBeNull();
    expect(verifySessionToken(`${wsToken}tamper`, "workspace", nowMs + 1000)).toBeNull();

    const adminToken = createSessionToken("admin", 300, nowMs);
    expect(verifySessionToken(adminToken, "admin", nowMs + 1000)?.scope).toBe("admin");
  });
});
