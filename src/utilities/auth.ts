import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const PH_ID_ISSUER = "https://id.purduehackers.com/api/auth";
export const PH_ID_AUTHORIZE_URL = `${PH_ID_ISSUER}/oauth2/authorize`;
export const PH_ID_TOKEN_URL = `${PH_ID_ISSUER}/oauth2/token`;
export const PH_ID_USERINFO_URL = `${PH_ID_ISSUER}/oauth2/userinfo`;

export const SESSION_COOKIE = "ph_events_session";
export const OAUTH_COOKIE = "ph_events_oauth";

export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
export const OAUTH_TTL_SECONDS = 10 * 60;

export interface SessionUser {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
  picture?: string;
  exp: number;
}

export interface OAuthState {
  state: string;
  verifier: string;
  next: string;
  exp: number;
}

function getEnv(): Record<string, string | undefined> {
  return import.meta.env as Record<string, string | undefined>;
}

/**
 * Returns true when Purdue Hackers ID OAuth and session signing secrets are present.
 */
export function isAuthConfigured(): boolean {
  const env = getEnv();
  return Boolean(
    env.PH_ID_CLIENT_ID &&
      env.PH_ID_CLIENT_SECRET &&
      env.SESSION_SECRET,
  );
}

/**
 * Prevents open redirects by allowing only relative single-slash paths.
 */
export function sanitizeNextPath(
  next: string | null | undefined,
  fallback = "/my-events",
): string {
  if (!next || typeof next !== "string") return fallback;
  const trimmed = next.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    trimmed.includes("\r") ||
    trimmed.includes("\n")
  ) {
    return fallback;
  }
  return trimmed;
}

/**
 * Signs a JSON-serializable payload into a compact `<base64url>.<hmac>` token.
 */
export function signPayload(payload: object, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = createHmac("sha256", secret).update(encoded).digest("base64url");
  return `${encoded}.${signature}`;
}

/**
 * Verifies a signed token using constant-time comparison and checks expiration.
 */
export function verifyPayload<T extends { exp?: number }>(
  token: string | null | undefined,
  secret: string,
): T | null {
  if (!token || !secret) return null;
  const dotIndex = token.indexOf(".");
  if (dotIndex <= 0) return null;
  const encoded = token.slice(0, dotIndex);
  const signature = token.slice(dotIndex + 1);
  if (!encoded || !signature) return null;

  const expected = createHmac("sha256", secret).update(encoded).digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(signature, "base64url");
  } catch {
    return null;
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as T;
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      typeof parsed.exp !== "number" ||
      parsed.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Creates a PKCE code_verifier and S256 code_challenge pair.
 */
export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

/**
 * Parses a single named cookie from a raw Cookie header.
 */
export function parseCookie(
  cookieHeader: string | null | undefined,
  name: string,
): string | null {
  if (!cookieHeader) return null;
  const prefix = `${name}=`;
  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }
  return null;
}

/**
 * Reads and validates the current user session from a Cookie header.
 */
export function readSession(cookieHeader: string | null | undefined): SessionUser | null {
  const secret = getEnv().SESSION_SECRET;
  if (!secret) return null;
  const token = parseCookie(cookieHeader, SESSION_COOKIE);
  const session = verifyPayload<SessionUser>(token, secret);
  if (!session || !session.sub || !session.email) return null;
  return session;
}

/**
 * Reads and validates the transient OAuth PKCE state cookie from a Cookie header.
 */
export function readOAuthState(cookieHeader: string | null | undefined): OAuthState | null {
  const secret = getEnv().SESSION_SECRET;
  if (!secret) return null;
  const token = parseCookie(cookieHeader, OAUTH_COOKIE);
  const oauth = verifyPayload<OAuthState>(token, secret);
  if (!oauth || !oauth.state || !oauth.verifier) return null;
  return oauth;
}

/**
 * Builds a Set-Cookie header string with HttpOnly and SameSite defaults.
 */
export function buildCookie(
  name: string,
  value: string,
  options: {
    maxAge: number;
    path?: string;
    secure?: boolean;
    httpOnly?: boolean;
    sameSite?: "Lax" | "Strict" | "None";
  },
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${options.path ?? "/"}`,
    `Max-Age=${options.maxAge}`,
    `SameSite=${options.sameSite ?? "Lax"}`,
  ];
  if (options.httpOnly !== false) parts.push("HttpOnly");
  if (options.secure) parts.push("Secure");
  return parts.join("; ");
}
