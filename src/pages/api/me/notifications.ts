export const prerender = false;

import type { APIRoute } from "astro";
import { CMS_URL } from "@/utilities/constants";
import { jsonResponse } from "@/utilities/cms";
import { readSession } from "@/utilities/auth";
import { postPreferences, validToken } from "@/utilities/weeklyProxy";

interface WeeklyAlertDoc {
  id: number | string;
  email?: string;
  token?: string | null;
  active?: boolean;
  useHistory?: boolean;
  workshops?: boolean;
  shows?: boolean;
  confirmations?: boolean;
  reminders?: boolean;
  updates?: boolean;
}

const DEFAULT_PREFS = {
  active: false,
  useHistory: true,
  workshops: false,
  shows: false,
  confirmations: true,
  reminders: true,
  updates: true,
  series: [] as { id: number; name: string; muted: boolean }[],
};

function cmsHeaders(json = false): Record<string, string> {
  return {
    Authorization: `service-accounts API-Key ${import.meta.env.PAYLOAD_API_KEY}`,
    ...(json ? { "Content-Type": "application/json" } : {}),
  };
}

async function findWeeklyDoc(email: string): Promise<WeeklyAlertDoc | null> {
  const params = new URLSearchParams({
    "where[or][0][email][equals]": email,
    limit: "1",
    depth: "0",
  });
  const lower = email.toLowerCase();
  if (lower !== email) {
    params.set("where[or][1][email][equals]", lower);
  }
  const res = await fetch(`${CMS_URL}/api/weekly-alerts?${params.toString()}`, {
    headers: cmsHeaders(),
  });
  if (!res.ok) throw new Error(`CMS lookup failed: ${res.status}`);
  const data = (await res.json()) as { docs?: WeeklyAlertDoc[] };
  return data.docs?.[0] ?? null;
}

function mapDocPrefs(doc: WeeklyAlertDoc) {
  return {
    active: Boolean(doc.active),
    useHistory: doc.useHistory !== false,
    workshops: Boolean(doc.workshops),
    shows: Boolean(doc.shows),
    confirmations: doc.confirmations !== false,
    reminders: doc.reminders !== false,
    updates: doc.updates !== false,
    series: [] as { id: number; name: string; muted: boolean }[],
  };
}

export const GET: APIRoute = async ({ request }) => {
  const session = readSession(request.headers.get("cookie"));
  if (!session) {
    return jsonResponse({ error: "Not signed in" }, 401, "private, no-store");
  }
  if (!session.emailVerified) {
    return jsonResponse({ error: "Verified email required" }, 403, "private, no-store");
  }

  try {
    const doc = await findWeeklyDoc(session.email);
    if (!doc) {
      return jsonResponse(DEFAULT_PREFS, 200, "private, no-store");
    }
    if (validToken(doc.token)) {
      const prefRes = await postPreferences({ action: "status", token: doc.token });
      if (prefRes.ok) {
        const body = await prefRes.json();
        return jsonResponse(body, 200, "private, no-store");
      }
    }
    return jsonResponse(mapDocPrefs(doc), 200, "private, no-store");
  } catch {
    return jsonResponse(
      { error: "Failed to load notification settings" },
      502,
      "private, no-store",
    );
  }
};

export const POST: APIRoute = async ({ request }) => {
  const session = readSession(request.headers.get("cookie"));
  if (!session) {
    return jsonResponse({ error: "Not signed in" }, 401);
  }
  if (!session.emailVerified) {
    return jsonResponse({ error: "Verified email required" }, 403);
  }

  const body = await request.json().catch(() => null);
  const {
    active,
    confirmations,
    reminders,
    updates,
    useHistory,
    workshops,
    shows,
    mutedSeries,
  } = body ?? {};

  if (
    ![
      active,
      confirmations,
      reminders,
      updates,
      useHistory,
      workshops,
      shows,
    ].every((v) => typeof v === "boolean") ||
    (active && !(useHistory || workshops || shows)) ||
    !Array.isArray(mutedSeries) ||
    mutedSeries.length > 500 ||
    !mutedSeries.every((id) => Number.isSafeInteger(id) && id > 0)
  ) {
    return jsonResponse({ ok: false }, 400);
  }

  const prefFields = {
    active,
    confirmations,
    reminders,
    updates,
    useHistory,
    workshops,
    shows,
  };

  try {
    const doc = await findWeeklyDoc(session.email);
    if (doc && validToken(doc.token)) {
      return postPreferences({
        action: "settings",
        token: doc.token,
        ...prefFields,
        mutedSeries,
      });
    }

    if (doc) {
      const patchRes = await fetch(`${CMS_URL}/api/weekly-alerts/${doc.id}`, {
        method: "PATCH",
        headers: cmsHeaders(true),
        body: JSON.stringify(prefFields),
      });
      if (!patchRes.ok) {
        return jsonResponse({ ok: false }, patchRes.status === 400 ? 400 : 502);
      }
      return jsonResponse({ ok: true });
    }

    const createRes = await fetch(`${CMS_URL}/api/weekly-alerts`, {
      method: "POST",
      headers: cmsHeaders(true),
      body: JSON.stringify({
        email: session.email.toLowerCase(),
        ...prefFields,
        confirmedAt: new Date().toISOString(),
      }),
    });
    if (!createRes.ok) {
      return jsonResponse({ ok: false }, createRes.status === 400 ? 400 : 502);
    }

    const created = (await createRes.json().catch(() => null)) as
      | { doc?: WeeklyAlertDoc }
      | WeeklyAlertDoc
      | null;
    const createdDoc = created && "doc" in created ? created.doc : created;
    if (createdDoc && validToken(createdDoc.token)) {
      await postPreferences({
        action: "settings",
        token: createdDoc.token,
        ...prefFields,
        mutedSeries,
      });
    }

    return jsonResponse({ ok: true });
  } catch {
    return jsonResponse({ ok: false }, 502);
  }
};
