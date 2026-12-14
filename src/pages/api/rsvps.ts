import type { APIRoute } from "astro";
import { CMS_URL } from "@/utilities/constants";
import { jsonResponse } from "@/utilities/cms";

export const prerender = false;

// Only forward guest input. The CMS checks the series against the current
// event and owns cancellation credentials and automatic RSVP provenance.
export const POST: APIRoute = async ({ request }) => {
  const body = await request.json().catch(() => null);
  const event = Number(body?.event);
  if (
    (typeof body?.event !== "string" && typeof body?.event !== "number") ||
    !Number.isSafeInteger(event) ||
    event < 1 ||
    typeof body?.email !== "string" ||
    !body.email.trim() ||
    (body.name != null && typeof body.name !== "string") ||
    (body.series != null && (!Number.isSafeInteger(body.series) || body.series < 1))
  ) {
    return jsonResponse({ error: "Invalid RSVP." }, 400);
  }
  try {
    const result = await fetch(`${CMS_URL}/api/rsvps?depth=0`, {
      method: "POST",
      headers: {
        Authorization: `service-accounts API-Key ${import.meta.env.PAYLOAD_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        event,
        email: body.email.trim(),
        name: body.name?.trim() || undefined,
        subscribeTo: body.series ?? undefined,
      }),
    });
    const data = await result.json();
    if (!result.ok) {
      const error = result.status < 500 && data.errors?.[0]?.message;
      return jsonResponse(
        { error: error || "Couldn't save your RSVP. Please try again." },
        result.status,
      );
    }
    const { cancelToken, seriesToken } = data.doc;
    return jsonResponse({ doc: { cancelToken, seriesToken } }, result.status);
  } catch {
    return jsonResponse({ error: "Couldn't save your RSVP. Please try again." }, 502);
  }
};
