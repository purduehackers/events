export const prerender = false;

import type { APIRoute } from "astro";
import { jsonResponse } from "@/utilities/cms";
import { readSession } from "@/utilities/auth";
import { postPreferences } from "@/utilities/weeklyProxy";

export const GET: APIRoute = async ({ request }) => {
  const session = readSession(request.headers.get("cookie"));
  if (!session) {
    return jsonResponse({ error: "Not signed in" }, 401, "private, no-store");
  }
  if (!session.emailVerified) {
    return jsonResponse({ error: "Verified email required" }, 403, "private, no-store");
  }

  return postPreferences(
    {
      action: "authenticated-status",
      email: session.email,
    },
    "private, no-store",
  );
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

  return postPreferences({
    action: "authenticated-settings",
    email: session.email,
    active,
    confirmations,
    reminders,
    updates,
    useHistory,
    workshops,
    shows,
    mutedSeries,
  });
};
