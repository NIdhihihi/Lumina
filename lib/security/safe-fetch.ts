import dns from "node:dns/promises";
import https from "node:https";
import net from "node:net";

const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_MAX_BYTES = 1_048_576; // 1 MB

export type LookupFn = (hostname: string) => Promise<{ address: string; family: number }[]>;

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }

  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8 ("this" network)
  if (a === 10) return true; // 10.0.0.0/8 (RFC 1918)
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC 1918)
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC 1918)
  if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && parts[2] === 2) return true; // 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 88 && parts[2] === 99) return true; // 192.88.99.0/24 (deprecated 6to4 anycast relay)
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 (benchmarking)
  if (a === 198 && b === 51 && parts[2] === 100) return true; // 198.51.100.0/24 (TEST-NET-2)
  if (a === 203 && b === 0 && parts[2] === 113) return true; // 203.0.113.0/24 (TEST-NET-3)
  if (a >= 224) return true; // multicast & reserved

  return false;
}

function parseIpv6Groups(rawIp: string): number[] | null {
  let ip = rawIp.toLowerCase();

  // Convert trailing dotted IPv4 (e.g. ::ffff:127.0.0.1 or ::127.0.0.1) into two 16-bit groups
  const lastColon = ip.lastIndexOf(":");
  if (lastColon >= 0 && ip.slice(lastColon + 1).includes(".")) {
    const ipv4Part = ip.slice(lastColon + 1);
    const v4Octets = ipv4Part.split(".").map(Number);
    if (v4Octets.length !== 4 || v4Octets.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return null;
    }
    const hi = ((v4Octets[0] << 8) | v4Octets[1]).toString(16);
    const lo = ((v4Octets[2] << 8) | v4Octets[3]).toString(16);
    ip = `${ip.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const halves = ip.split("::");
  if (halves.length > 2) return null;

  const parseHalf = (half: string): number[] | null => {
    if (!half) return [];
    const tokens = half.split(":");
    const out: number[] = [];
    for (const token of tokens) {
      if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
      out.push(parseInt(token, 16));
    }
    return out;
  };

  const left = parseHalf(halves[0]);
  if (!left) return null;

  if (halves.length === 1) {
    return left.length === 8 ? left : null;
  }

  const right = parseHalf(halves[1]);
  if (!right) return null;

  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;

  return [...left, ...new Array(missing).fill(0), ...right];
}

export function isBlockedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  const version = net.isIP(ip);

  if (version === 4) {
    return isBlockedIpv4(ip);
  }

  if (version === 6) {
    const groups = parseIpv6Groups(ip);
    if (!groups) return true;

    // Permit only globally reachable 2000::/3 unicast, rejecting 2001::/23 by default
    // (Teredo, Benchmarking, ORCHID, unassigned) as well as Documentation (2001:db8::/32,
    // 3fff::/20) and 6to4 (2002::/16).
    const [g0, g1] = groups;
    const isGlobalUnicast = g0 >= 0x2000 && g0 <= 0x3fff;
    if (!isGlobalUnicast) return true;
    if (g0 === 0x2001 && (g1 <= 0x01ff || g1 === 0x0db8)) return true;
    if (g0 === 0x2002) return true;
    if (g0 === 0x3fff && g1 <= 0x0fff) return true;

    return false;
  }

  return true;
}

export async function validatePublicHttpsUrl(
  rawUrl: string,
  lookupFn: LookupFn = (host) => dns.lookup(host, { all: true })
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Invalid URL format.");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("Only HTTPS URLs are permitted.");
  }

  if (parsed.username || parsed.password) {
    throw new Error("Credentials in URLs are not permitted.");
  }

  const hostname = parsed.hostname.toLowerCase();
  const normalizedHost = hostname.replace(/\.+$/, "");
  if (
    !normalizedHost ||
    normalizedHost === "localhost" ||
    normalizedHost.endsWith(".localhost") ||
    normalizedHost.endsWith(".local")
  ) {
    throw new Error("Local or internal hostnames are not permitted.");
  }

  if (net.isIP(hostname.replace(/^\[|\]$/g, ""))) {
    if (isBlockedIp(hostname)) {
      throw new Error("Blocked private, loopback, or link-local IP address.");
    }
    return parsed;
  }

  let addresses: { address: string; family: number }[];
  try {
    addresses = await lookupFn(hostname);
  } catch {
    throw new Error("Could not resolve Moodle host.");
  }

  if (!addresses || addresses.length === 0) {
    throw new Error("Moodle host resolved to no addresses.");
  }

  for (const entry of addresses) {
    if (isBlockedIp(entry.address)) {
      throw new Error("Resolved host points to a blocked internal, loopback, or link-local network.");
    }
  }

  return parsed;
}

export interface SafeFetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  lookupFn?: LookupFn;
}

export async function fetchSafeText(rawUrl: string, options: SafeFetchOptions = {}): Promise<string> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const lookupFn: LookupFn = options.lookupFn ?? ((host) => dns.lookup(host, { all: true }));

  return new Promise<string>((resolve, reject) => {
    let settled = false;
    let activeReq: ReturnType<typeof https.request> | null = null;
    let activeRes: import("node:http").IncomingMessage | null = null;
    const deadlineAt = Date.now() + timeoutMs;

    const finish = (err: Error | null, result?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadlineTimer);
      if (err) {
        activeRes?.destroy();
        activeReq?.destroy();
        reject(err);
      } else {
        resolve(result ?? "");
      }
    };

    const deadlineTimer = setTimeout(() => {
      finish(new Error("Moodle feed request timed out."));
    }, timeoutMs);

    validatePublicHttpsUrl(rawUrl, lookupFn)
      .then((validatedUrl) => {
        if (settled || Date.now() >= deadlineAt) {
          finish(new Error("Moodle feed request timed out."));
          return;
        }

        // Pin socket resolution via custom lookup inside https.request so DNS rebinding cannot
        // substitute an internal address between validation and TCP connect, while preserving TLS SNI.
        const pinnedLookup: https.RequestOptions["lookup"] = (hostname, opts, callback) => {
          if (settled || Date.now() >= deadlineAt) {
            callback(new Error("Moodle feed request timed out."), "");
            return;
          }
          lookupFn(hostname)
            .then((addresses) => {
              if (settled || Date.now() >= deadlineAt) {
                callback(new Error("Moodle feed request timed out."), "");
                return;
              }
              if (!addresses || addresses.length === 0) {
                callback(new Error("Host resolved to no addresses."), "");
                return;
              }
              for (const entry of addresses) {
                if (isBlockedIp(entry.address)) {
                  callback(new Error("Resolved host points to a blocked internal, loopback, or link-local network."), "");
                  return;
                }
              }
              if (typeof opts === "object" && opts !== null && opts.all) {
                (callback as (err: NodeJS.ErrnoException | null, addresses: { address: string; family: number }[]) => void)(
                  null,
                  addresses
                );
              } else {
                callback(null, addresses[0].address, addresses[0].family);
              }
            })
            .catch((err) => {
              callback(err instanceof Error ? err : new Error("DNS lookup failed."), "");
            });
        };

        const req = https.request(
          validatedUrl,
          {
            method: "GET",
            agent: false, // Disable socket pooling so every request uses pinnedLookup & fresh TCP verification
            headers: {
              "User-Agent": "Lumina-Student-OS/1.0",
              "Accept-Encoding": "identity",
            },
            lookup: pinnedLookup,
          },
          (res) => {
            activeRes = res;
            const status = res.statusCode ?? 0;

            if (status >= 300 && status < 400) {
              res.resume();
              finish(new Error("Redirects are not permitted when fetching Moodle feeds."));
              return;
            }

            if (status < 200 || status >= 300) {
              res.resume();
              finish(new Error(`Remote server returned HTTP ${status}.`));
              return;
            }

            const rawEncoding = res.headers["content-encoding"];
            const encoding = Array.isArray(rawEncoding) ? rawEncoding.join(",") : rawEncoding;
            if (encoding && encoding.trim().toLowerCase() !== "identity") {
              res.resume();
              finish(new Error("Compressed Moodle feed responses are not supported."));
              return;
            }

            const contentLength = Number(res.headers["content-length"] || "0");
            if (contentLength > maxBytes) {
              finish(new Error(`Feed exceeds maximum allowed size (${Math.round(maxBytes / 1024)} KB).`));
              return;
            }

            const chunks: Buffer[] = [];
            let totalBytes = 0;

            res.on("data", (chunk: Buffer) => {
              totalBytes += chunk.byteLength;
              if (totalBytes > maxBytes) {
                finish(new Error(`Feed exceeds maximum allowed size (${Math.round(maxBytes / 1024)} KB).`));
                return;
              }
              chunks.push(chunk);
            });

            res.on("end", () => {
              if (Date.now() >= deadlineAt) {
                finish(new Error("Moodle feed request timed out."));
                return;
              }
              finish(null, Buffer.concat(chunks, totalBytes).toString("utf-8"));
            });

            res.on("error", (err) => {
              finish(err instanceof Error ? err : new Error("Response stream failed."));
            });
          }
        );

        activeReq = req;

        req.on("socket", (socket) => {
          socket.on("connect", () => {
            if (socket.remoteAddress && isBlockedIp(socket.remoteAddress)) {
              finish(new Error("Connected peer address is in a blocked network."));
            }
          });
        });

        req.on("error", (err) => {
          finish(err instanceof Error ? err : new Error("Request failed."));
        });

        req.end();
      })
      .catch((err) => {
        finish(err instanceof Error ? err : new Error("Failed to validate Moodle feed URL."));
      });
  });
}
