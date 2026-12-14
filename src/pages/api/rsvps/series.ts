import type { APIRoute } from "astro";
import { CMS_URL } from "@/utilities/constants";
import { jsonResponse } from "@/utilities/cms";

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  const { token, action } = (await request.json().catch(() => null)) ?? {};
  if (
    typeof token !== "string" ||
    !/^[a-f0-9]{48}$/.test(token) ||
    (action !== "status" && action !== "stop")
  ) {
    return jsonResponse({ error: "Invalid request" }, 400);
  }

  try {
    const response = await fetch(`${CMS_URL}/api/rsvps/series`, {
      method: "POST",
      headers: {
        Authorization: `service-accounts API-Key ${import.meta.env.PAYLOAD_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ token, action }),
    });
    if (response.ok) return jsonResponse(await response.json());
  } catch {
    // Avoid returning upstream errors containing private request details.
  }
  return jsonResponse({ error: "Couldn't reach the RSVP list." }, 502);
};
