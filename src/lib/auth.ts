// Uses Web Crypto (crypto.subtle) instead of node:crypto because the
// middleware runs on the Edge runtime, where Node's crypto module is
// unavailable. Web Crypto works in both runtimes (Node 18+ and Edge).

export const SESSION_COOKIE = "alfred_session";

function secret(): string {
  const pw = process.env.APP_PASSWORD;
  if (!pw) throw new Error("APP_PASSWORD is not set");
  return pw;
}

// The session token is an HMAC of a fixed payload keyed by APP_PASSWORD.
// Single-user, so there's nothing per-user to encode; changing the password
// invalidates all sessions.
export async function sessionToken(): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode("alfred-session-v1"));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function verifySessionToken(token: string | undefined): Promise<boolean> {
  if (!token) return false;
  return constantTimeEqual(token, await sessionToken());
}

export function verifyPassword(password: string): boolean {
  return constantTimeEqual(password, secret());
}
