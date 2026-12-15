export const prerender = false;

import type { APIRoute } from "astro";
import { CMS_URL } from "@/utilities/constants";
import { jsonResponse } from "@/utilities/cms";
import { readSession } from "@/utilities/auth";

export const POST: APIRoute = async ({ request }) => {
  const session = readSession(request.headers.get("cookie"));
  if (!session) {
    return jsonResponse({ error: "Not signed in" }, 401);
  }
  if (!session.emailVerified) {
    return jsonResponse({ error: "Verified email required" }, 403);
  }

  const body = await request.json().catch(() => null);
  const rsvpId = Number(body?.rsvpId);
  if (
    (typeof body?.rsvpId !== "number" && typeof body?.rsvpId !== "string") ||
    !Number.isSafeInteger(rsvpId) ||
    rsvpId < 1
  ) {
    return jsonResponse({ error: "Invalid RSVP id" }, 400);
  }

  try {
    const authHeader = `service-accounts API-Key ${import.meta.env.PAYLOAD_API_KEY}`;
    const docRes = await fetch(`${CMS_URL}/api/rsvps/${rsvpId}?depth=0`, {
      headers: { Authorization: authHeader },
    });
    if (docRes.status === 404) {
      return jsonResponse({ error: "RSVP not found" }, 404);
    }
    if (!docRes.ok) {
      return jsonResponse({ error: "Failed to look up RSVP" }, 502);
    }

    const doc = (await docRes.json()) as {
      email?: string | null;
      cancelToken?: string | null;
    };
    if (
      !doc.email ||
      doc.email.trim().toLowerCase() !== session.email.trim().toLowerCase()
    ) {
      return jsonResponse({ error: "Forbidden" }, 403);
    }
    if (!doc.cancelToken) {
      return jsonResponse({ error: "RSVP cannot be cancelled" }, 400);
    }

    const cancelRes = await fetch(`${CMS_URL}/api/rsvps/cancel`, {
      method: "POST",
      headers: {
        Authorization: authHeader,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ token: doc.cancelToken }),
    });
    if (!cancelRes.ok) {
      return jsonResponse({ error: "Failed to cancel RSVP" }, 502);
    }

    return jsonResponse({ ok: true });
  } catch {
    return jsonResponse({ error: "Failed to cancel RSVP" }, 502);
  }
};
