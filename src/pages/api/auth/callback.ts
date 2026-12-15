export const prerender = false;

import type { APIRoute } from "astro";
import { jsonResponse } from "@/utilities/cms";
import {
  buildCookie,
  isAuthConfigured,
  OAUTH_COOKIE,
  PH_ID_TOKEN_URL,
  PH_ID_USERINFO_URL,
  readOAuthState,
  sanitizeNextPath,
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  signPayload,
  type SessionUser,
} from "@/utilities/auth";

export const GET: APIRoute = async ({ request, url }) => {
  if (!isAuthConfigured()) {
    return jsonResponse({ error: "Purdue Hackers ID auth is not configured" }, 503);
  }

  const secure = url.protocol === "https:";
  const clearOauth = buildCookie(OAUTH_COOKIE, "", {
    maxAge: 0,
    path: "/api/auth",
    secure,
  });

  const oauth = readOAuthState(request.headers.get("cookie"));
  const fallbackRedirect = sanitizeNextPath(oauth?.next, "/");
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const errorParam = url.searchParams.get("error");

  if (errorParam || !oauth || !code || !state || state !== oauth.state) {
    return new Response(null, {
      status: 302,
      headers: {
        Location: fallbackRedirect,
        "Cache-Control": "no-store",
        "Set-Cookie": clearOauth,
      },
    });
  }

  const env = import.meta.env as Record<string, string>;
  const redirectUri = new URL("/api/auth/callback", url.origin).toString();

  try {
    const basicAuth = Buffer.from(
      `${encodeURIComponent(env.PH_ID_CLIENT_ID)}:${encodeURIComponent(env.PH_ID_CLIENT_SECRET)}`,
    ).toString("base64");
    const tokenRes = await fetch(PH_ID_TOKEN_URL, {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        code_verifier: oauth.verifier,
      }).toString(),
    });
    if (!tokenRes.ok) {
      console.error("PH ID token exchange failed", tokenRes.status);
      return new Response(null, {
        status: 302,
        headers: {
          Location: fallbackRedirect,
          "Cache-Control": "no-store",
          "Set-Cookie": clearOauth,
        },
      });
    }

    const tokens = (await tokenRes.json()) as { access_token?: string };
    if (!tokens.access_token) {
      return new Response(null, {
        status: 302,
        headers: {
          Location: fallbackRedirect,
          "Cache-Control": "no-store",
          "Set-Cookie": clearOauth,
        },
      });
    }

    const userRes = await fetch(PH_ID_USERINFO_URL, {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    if (!userRes.ok) {
      console.error("PH ID userinfo failed", userRes.status);
      return new Response(null, {
        status: 302,
        headers: {
          Location: fallbackRedirect,
          "Cache-Control": "no-store",
          "Set-Cookie": clearOauth,
        },
      });
    }

    const info = (await userRes.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
      preferred_username?: string;
      picture?: string;
    };
    if (!info.sub || !info.email) {
      return new Response(null, {
        status: 302,
        headers: {
          Location: fallbackRedirect,
          "Cache-Control": "no-store",
          "Set-Cookie": clearOauth,
        },
      });
    }

    const session: SessionUser = {
      sub: info.sub,
      email: info.email.trim(),
      emailVerified: Boolean(info.email_verified),
      name:
        info.name?.trim() ||
        info.preferred_username?.trim() ||
        info.email.trim(),
      ...(info.picture ? { picture: info.picture } : {}),
      exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
    };

    const sessionToken = signPayload(session, env.SESSION_SECRET);
    const headers = new Headers({
      Location: sanitizeNextPath(oauth.next, "/my-events"),
      "Cache-Control": "no-store",
    });
    headers.append("Set-Cookie", clearOauth);
    headers.append(
      "Set-Cookie",
      buildCookie(SESSION_COOKIE, sessionToken, {
        maxAge: SESSION_TTL_SECONDS,
        path: "/",
        secure,
      }),
    );

    return new Response(null, { status: 302, headers });
  } catch {
    return new Response(null, {
      status: 302,
      headers: {
        Location: fallbackRedirect,
        "Cache-Control": "no-store",
        "Set-Cookie": clearOauth,
      },
    });
  }
};
