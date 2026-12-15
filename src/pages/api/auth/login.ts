export const prerender = false;

import { randomBytes } from "node:crypto";
import type { APIRoute } from "astro";
import { jsonResponse } from "@/utilities/cms";
import {
  buildCookie,
  createPkcePair,
  isAuthConfigured,
  OAUTH_COOKIE,
  OAUTH_TTL_SECONDS,
  PH_ID_AUTHORIZE_URL,
  sanitizeNextPath,
  signPayload,
} from "@/utilities/auth";

export const GET: APIRoute = async ({ url }) => {
  if (!isAuthConfigured()) {
    return jsonResponse({ error: "Purdue Hackers ID auth is not configured" }, 503);
  }

  const env = import.meta.env as Record<string, string>;
  const next = sanitizeNextPath(url.searchParams.get("next"), "/my-events");
  const state = randomBytes(24).toString("hex");
  const { verifier, challenge } = createPkcePair();
  const exp = Math.floor(Date.now() / 1000) + OAUTH_TTL_SECONDS;

  const oauthToken = signPayload({ state, verifier, next, exp }, env.SESSION_SECRET);
  const redirectUri = new URL("/api/auth/callback", url.origin).toString();

  const authUrl = new URL(PH_ID_AUTHORIZE_URL);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("client_id", env.PH_ID_CLIENT_ID);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("scope", "openid profile email");
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("code_challenge", challenge);
  authUrl.searchParams.set("code_challenge_method", "S256");

  return new Response(null, {
    status: 302,
    headers: {
      Location: authUrl.toString(),
      "Cache-Control": "no-store",
      "Set-Cookie": buildCookie(OAUTH_COOKIE, oauthToken, {
        maxAge: OAUTH_TTL_SECONDS,
        path: "/api/auth",
        secure: url.protocol === "https:",
      }),
    },
  });
};
