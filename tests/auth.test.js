import { afterEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  OAUTH_COOKIE,
  PH_ID_AUTHORIZE_URL,
  PH_ID_TOKEN_URL,
  PH_ID_USERINFO_URL,
  SESSION_COOKIE,
  parseCookie,
  readSession,
  sanitizeNextPath,
  signPayload,
  verifyPayload,
} from "../src/utilities/auth";
import { GET as loginGet } from "../src/pages/api/auth/login";
import { GET as callbackGet } from "../src/pages/api/auth/callback";
import { GET as meGet } from "../src/pages/api/auth/me";
import { POST as logoutPost } from "../src/pages/api/auth/logout";
import { GET as myRsvpsGet } from "../src/pages/api/me/rsvps";
import { POST as cancelMyRsvpPost } from "../src/pages/api/me/rsvps/cancel";
import {
  GET as myNotificationsGet,
  POST as myNotificationsPost,
} from "../src/pages/api/me/notifications";
import {
  PROFILE_KEY,
  SAVED_EMAILS_KEY,
  readSavedEmails,
  rememberEmail,
} from "../src/utilities/rsvpStorage";

const originalFetch = globalThis.fetch;
const originalLocalStorage = globalThis.localStorage;
const originalEnv = {
  PH_ID_CLIENT_ID: process.env.PH_ID_CLIENT_ID,
  PH_ID_CLIENT_SECRET: process.env.PH_ID_CLIENT_SECRET,
  SESSION_SECRET: process.env.SESSION_SECRET,
  PAYLOAD_API_KEY: process.env.PAYLOAD_API_KEY,
};

function restoreEnv() {
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function setTestAuthEnv() {
  process.env.PH_ID_CLIENT_ID = "test-client-id";
  process.env.PH_ID_CLIENT_SECRET = "test-client-secret";
  process.env.SESSION_SECRET = "test-session-secret-0123456789abcdef";
  process.env.PAYLOAD_API_KEY = "test-payload-key";
}

function makeSessionCookie(overrides = {}) {
  const secret = process.env.SESSION_SECRET;
  const payload = {
    sub: "user-123",
    email: "Artus@purduehackers.com",
    emailVerified: true,
    name: "Artus Mosquet",
    exp: Math.floor(Date.now() / 1000) + 3600,
    ...overrides,
  };
  return `${SESSION_COOKIE}=${encodeURIComponent(signPayload(payload, secret))}`;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalLocalStorage === undefined) delete globalThis.localStorage;
  else globalThis.localStorage = originalLocalStorage;
  restoreEnv();
});

test("sanitizeNextPath blocks open redirects and keeps safe relative paths", () => {
  expect(sanitizeNextPath("/events/hack-night/7.13")).toBe("/events/hack-night/7.13");
  expect(sanitizeNextPath("/my-events?tab=past")).toBe("/my-events?tab=past");
  expect(sanitizeNextPath("https://evil.example")).toBe("/my-events");
  expect(sanitizeNextPath("//evil.example")).toBe("/my-events");
  expect(sanitizeNextPath("/\\evil.example")).toBe("/my-events");
  expect(sanitizeNextPath("", "/")).toBe("/");
});

test("signPayload and verifyPayload reject tampered and expired tokens", () => {
  const secret = "secret-key";
  const valid = signPayload(
    { sub: "u1", exp: Math.floor(Date.now() / 1000) + 60 },
    secret,
  );
  expect(verifyPayload(valid, secret)?.sub).toBe("u1");

  const [body, sig] = valid.split(".");
  const tampered = `${body}.${sig.startsWith("A") ? "B" : "A"}${sig.slice(1)}`;
  expect(verifyPayload(tampered, secret)).toBeNull();
  expect(verifyPayload(valid, "wrong-secret")).toBeNull();

  const expired = signPayload(
    { sub: "u1", exp: Math.floor(Date.now() / 1000) - 10 },
    secret,
  );
  expect(verifyPayload(expired, secret)).toBeNull();
});

test("GET /api/auth/login returns 503 when unconfigured", async () => {
  delete process.env.PH_ID_CLIENT_ID;
  delete process.env.PH_ID_CLIENT_SECRET;
  delete process.env.SESSION_SECRET;

  const res = await loginGet({
    url: new URL("https://events.purduehackers.com/api/auth/login"),
  });
  expect(res.status).toBe(503);
});

test("GET /api/auth/login redirects to Purdue Hackers ID with PKCE and OAuth cookie", async () => {
  setTestAuthEnv();
  const res = await loginGet({
    url: new URL("https://events.purduehackers.com/api/auth/login?next=%2Fevents%2Fhack-night%2F7.13"),
  });
  expect(res.status).toBe(302);
  const location = new URL(res.headers.get("Location"));
  expect(`${location.origin}${location.pathname}`).toBe(PH_ID_AUTHORIZE_URL);
  expect(location.searchParams.get("client_id")).toBe("test-client-id");
  expect(location.searchParams.get("redirect_uri")).toBe(
    "https://events.purduehackers.com/api/auth/callback",
  );
  expect(location.searchParams.get("code_challenge_method")).toBe("S256");

  const setCookie = res.headers.get("Set-Cookie");
  expect(setCookie).toContain(`${OAUTH_COOKIE}=`);
  expect(setCookie).toContain("HttpOnly");

  const token = parseCookie(setCookie.split(";")[0], OAUTH_COOKIE);
  const oauth = verifyPayload(token, process.env.SESSION_SECRET);
  expect(oauth.state).toBe(location.searchParams.get("state"));
  expect(oauth.next).toBe("/events/hack-night/7.13");
  const expectedChallenge = createHash("sha256").update(oauth.verifier).digest("base64url");
  expect(location.searchParams.get("code_challenge")).toBe(expectedChallenge);
});

test("GET /api/auth/callback exchanges code and sets signed session cookie", async () => {
  setTestAuthEnv();
  const oauthCookieVal = signPayload(
    {
      state: "state-abc",
      verifier: "verifier-xyz",
      next: "/my-events",
      exp: Math.floor(Date.now() / 1000) + 300,
    },
    process.env.SESSION_SECRET,
  );

  const fetchCalls = [];
  globalThis.fetch = async (url, init) => {
    fetchCalls.push([String(url), init]);
    if (String(url) === PH_ID_TOKEN_URL) {
      return Response.json({ access_token: "access-123" }, { status: 200 });
    }
    if (String(url) === PH_ID_USERINFO_URL) {
      return Response.json(
        {
          sub: "ph-user-42",
          email: "member@purduehackers.com",
          email_verified: true,
          name: "Ada Lovelace",
          picture: "https://example.org/ada.png",
        },
        { status: 200 },
      );
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

  const res = await callbackGet({
    request: new Request("https://events.purduehackers.com/api/auth/callback", {
      headers: { Cookie: `${OAUTH_COOKIE}=${encodeURIComponent(oauthCookieVal)}` },
    }),
    url: new URL(
      "https://events.purduehackers.com/api/auth/callback?code=auth-code-1&state=state-abc",
    ),
  });

  expect(res.status).toBe(302);
  expect(res.headers.get("Location")).toBe("/my-events");
  expect(fetchCalls).toHaveLength(2);

  const [tokenUrl, tokenInit] = fetchCalls[0];
  expect(tokenUrl).toBe(PH_ID_TOKEN_URL);
  expect(tokenInit.headers.Authorization).toStartWith("Basic ");
  const decodedAuth = Buffer.from(
    tokenInit.headers.Authorization.slice("Basic ".length),
    "base64",
  ).toString("utf8");
  expect(decodedAuth).toBe("test-client-id:test-client-secret");
  expect(String(tokenInit.body)).not.toContain("client_secret");

  const cookies = res.headers.getSetCookie();
  const sessionCookie = cookies.find((c) => c.startsWith(`${SESSION_COOKIE}=`));
  expect(sessionCookie).toBeTruthy();
  const session = readSession(sessionCookie.split(";")[0]);
  expect(session.sub).toBe("ph-user-42");
  expect(session.email).toBe("member@purduehackers.com");
  expect(session.emailVerified).toBe(true);
  expect(session.name).toBe("Ada Lovelace");
});

test("GET /api/auth/callback rejects mismatched state without exchanging code", async () => {
  setTestAuthEnv();
  let called = false;
  globalThis.fetch = async () => {
    called = true;
    return Response.json({});
  };

  const oauthCookieVal = signPayload(
    {
      state: "expected-state",
      verifier: "v",
      next: "/my-events",
      exp: Math.floor(Date.now() / 1000) + 300,
    },
    process.env.SESSION_SECRET,
  );

  const res = await callbackGet({
    request: new Request("https://events.purduehackers.com/api/auth/callback", {
      headers: { Cookie: `${OAUTH_COOKIE}=${encodeURIComponent(oauthCookieVal)}` },
    }),
    url: new URL(
      "https://events.purduehackers.com/api/auth/callback?code=code&state=wrong-state",
    ),
  });

  expect(res.status).toBe(302);
  expect(called).toBe(false);
  expect(res.headers.getSetCookie().some((c) => c.startsWith(`${SESSION_COOKIE}=`))).toBe(false);
});

test("GET /api/auth/me and POST /api/auth/logout return and clear user state", async () => {
  setTestAuthEnv();
  const cookie = makeSessionCookie();

  const meRes = await meGet({
    request: new Request("https://events.purduehackers.com/api/auth/me", {
      headers: { Cookie: cookie },
    }),
  });
  expect(meRes.status).toBe(200);
  expect(meRes.headers.get("Cache-Control")).toBe("private, no-store");
  const meJson = await meRes.json();
  expect(meJson.configured).toBe(true);
  expect(meJson.user.email).toBe("Artus@purduehackers.com");
  expect(meJson.user.exp).toBeUndefined();

  const outRes = await logoutPost({
    url: new URL("https://events.purduehackers.com/api/auth/logout"),
  });
  expect(outRes.status).toBe(200);
  expect(outRes.headers.get("Set-Cookie")).toContain("Max-Age=0");
});

test("GET /api/me/rsvps requires auth and returns upcoming/past events without cancelToken", async () => {
  setTestAuthEnv();

  const unauthRes = await myRsvpsGet({
    request: new Request("https://events.purduehackers.com/api/me/rsvps"),
    url: new URL("https://events.purduehackers.com/api/me/rsvps"),
  });
  expect(unauthRes.status).toBe(401);

  let requestedUrl = "";
  globalThis.fetch = async (url) => {
    requestedUrl = String(url);
    return Response.json({
      docs: [
        {
          id: 101,
          createdAt: "2026-12-01T00:00:00.000Z",
          cancelToken: "secret-cancel-token-1",
          event: {
            id: 11,
            name: "Future Hack Night",
            slug: "7.99",
            published: true,
            eventType: "hack-night",
            start: "2099-01-16T01:00:00.000Z",
            end: "2099-01-16T07:00:00.000Z",
            location_name: "HIVE",
          },
        },
        {
          id: 102,
          createdAt: "2024-10-01T00:00:00.000Z",
          cancelToken: "secret-cancel-token-2",
          event: {
            id: 12,
            name: "Past Workshop",
            slug: "past-ws",
            published: true,
            eventType: "workshop",
            start: "2024-10-10T22:00:00.000Z",
            end: "2024-10-11T00:00:00.000Z",
            location_name: "WALC",
          },
        },
      ],
    });
  };

  const res = await myRsvpsGet({
    request: new Request("https://events.purduehackers.com/api/me/rsvps", {
      headers: { Cookie: makeSessionCookie() },
    }),
    url: new URL("https://events.purduehackers.com/api/me/rsvps"),
  });
  expect(res.status).toBe(200);
  expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  expect(requestedUrl).toContain("where%5Bor%5D%5B0%5D%5Bemail%5D%5Bequals%5D=Artus%40purduehackers.com");
  expect(requestedUrl).toContain("where%5Bor%5D%5B1%5D%5Bemail%5D%5Bequals%5D=artus%40purduehackers.com");

  const data = await res.json();
  expect(data.upcoming).toHaveLength(1);
  expect(data.past).toHaveLength(1);
  expect(data.upcoming[0].event.name).toBe("Future Hack Night");
  expect(data.upcoming[0].canCancel).toBe(true);
  expect(data.upcoming[0].cancelToken).toBeUndefined();
  expect(data.past[0].event.name).toBe("Past Workshop");
  expect(data.past[0].cancelToken).toBeUndefined();
});

test("POST /api/me/rsvps/cancel verifies ownership and forwards stored cancelToken", async () => {
  setTestAuthEnv();

  const unauthRes = await cancelMyRsvpPost({
    request: new Request("https://events.purduehackers.com/api/me/rsvps/cancel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rsvpId: 101 }),
    }),
  });
  expect(unauthRes.status).toBe(401);

  globalThis.fetch = async () =>
    Response.json({
      email: "someone-else@purduehackers.com",
      cancelToken: "tok",
    });
  const forbiddenRes = await cancelMyRsvpPost({
    request: new Request("https://events.purduehackers.com/api/me/rsvps/cancel", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: makeSessionCookie(),
      },
      body: JSON.stringify({ rsvpId: 101 }),
    }),
  });
  expect(forbiddenRes.status).toBe(403);

  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push([String(url), init?.method, init?.body ? JSON.parse(init.body) : null]);
    if (String(url).includes("/api/rsvps/101")) {
      return Response.json({
        email: "artus@purduehackers.com",
        cancelToken: "real-cancel-tok",
      });
    }
    if (String(url).endsWith("/api/rsvps/cancel")) {
      return Response.json({ ok: true });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const okRes = await cancelMyRsvpPost({
    request: new Request("https://events.purduehackers.com/api/me/rsvps/cancel", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: makeSessionCookie(),
      },
      body: JSON.stringify({ rsvpId: 101 }),
    }),
  });
  expect(okRes.status).toBe(200);
  expect(calls).toEqual([
    ["https://cms.purduehackers.com/api/rsvps/101?depth=0", undefined, null],
    ["https://cms.purduehackers.com/api/rsvps/cancel", "POST", { token: "real-cancel-tok" }],
  ]);
});

test("GET /api/me/notifications requires verified auth and proxies authenticated-status without leaking extra fields", async () => {
  setTestAuthEnv();

  const unauthRes = await myNotificationsGet({
    request: new Request("https://events.purduehackers.com/api/me/notifications"),
  });
  expect(unauthRes.status).toBe(401);

  const unverifiedRes = await myNotificationsGet({
    request: new Request("https://events.purduehackers.com/api/me/notifications", {
      headers: { Cookie: makeSessionCookie({ emailVerified: false }) },
    }),
  });
  expect(unverifiedRes.status).toBe(403);

  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push([String(url), init?.method ?? "GET", JSON.parse(init.body)]);
    return Response.json({
      active: true,
      useHistory: true,
      workshops: false,
      shows: true,
      confirmations: true,
      reminders: false,
      updates: true,
      token: "a".repeat(64),
      email: "hidden@purduehackers.com",
      series: [{ id: 1, name: "Hack Night", muted: false, secret: "x" }],
    });
  };

  const prefsRes = await myNotificationsGet({
    request: new Request("https://events.purduehackers.com/api/me/notifications", {
      headers: { Cookie: makeSessionCookie() },
    }),
  });
  expect(prefsRes.status).toBe(200);
  expect(prefsRes.headers.get("Cache-Control")).toBe("private, no-store");
  expect(calls).toEqual([
    [
      "https://cms.purduehackers.com/api/weekly-alerts/preferences",
      "POST",
      { action: "authenticated-status", email: "Artus@purduehackers.com" },
    ],
  ]);

  const prefs = await prefsRes.json();
  expect(prefs.token).toBeUndefined();
  expect(prefs.email).toBeUndefined();
  expect(prefs).toEqual({
    active: true,
    useHistory: true,
    workshops: false,
    shows: true,
    confirmations: true,
    reminders: false,
    updates: true,
    series: [{ id: 1, name: "Hack Night", muted: false }],
  });
});

test("POST /api/me/notifications requires verified auth, validates payload, and calls authenticated-settings", async () => {
  setTestAuthEnv();

  const payload = {
    active: true,
    useHistory: true,
    workshops: false,
    shows: false,
    confirmations: true,
    reminders: true,
    updates: false,
    mutedSeries: [2],
  };

  const unauthRes = await myNotificationsPost({
    request: new Request("https://events.purduehackers.com/api/me/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  });
  expect(unauthRes.status).toBe(401);

  const unverifiedRes = await myNotificationsPost({
    request: new Request("https://events.purduehackers.com/api/me/notifications", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: makeSessionCookie({ emailVerified: false }),
      },
      body: JSON.stringify(payload),
    }),
  });
  expect(unverifiedRes.status).toBe(403);

  const badRes = await myNotificationsPost({
    request: new Request("https://events.purduehackers.com/api/me/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: makeSessionCookie() },
      body: JSON.stringify({ ...payload, useHistory: false }),
    }),
  });
  expect(badRes.status).toBe(400);

  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push([String(url), init?.method ?? "GET", JSON.parse(init.body)]);
    return Response.json({ ok: true });
  };

  const saveRes = await myNotificationsPost({
    request: new Request("https://events.purduehackers.com/api/me/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: makeSessionCookie() },
      body: JSON.stringify(payload),
    }),
  });
  expect(saveRes.status).toBe(200);
  expect(await saveRes.json()).toEqual({ ok: true });
  expect(calls).toEqual([
    [
      "https://cms.purduehackers.com/api/weekly-alerts/preferences",
      "POST",
      {
        action: "authenticated-settings",
        email: "Artus@purduehackers.com",
        ...payload,
      },
    ],
  ]);
});

test("readSavedEmails and rememberEmail seed from PROFILE_KEY and deduplicate case-insensitively", () => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, String(value)),
  };

  store.set(PROFILE_KEY, JSON.stringify({ email: "Guest@purdue.edu", name: "Guest" }));
  expect(readSavedEmails()).toEqual(["Guest@purdue.edu"]);

  expect(rememberEmail("second@purduehackers.com")).toEqual([
    "second@purduehackers.com",
    "Guest@purdue.edu",
  ]);
  expect(rememberEmail("  guest@purdue.edu  ")).toEqual([
    "guest@purdue.edu",
    "second@purduehackers.com",
  ]);
  expect(JSON.parse(store.get(SAVED_EMAILS_KEY))).toEqual([
    "guest@purdue.edu",
    "second@purduehackers.com",
  ]);
  expect(JSON.parse(store.get(PROFILE_KEY))).toEqual({
    email: "Guest@purdue.edu",
    name: "Guest",
  });
});
