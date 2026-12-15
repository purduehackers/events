import type { APIRoute } from "astro";
import { CMS_URL } from "@/utilities/constants";
import { jsonResponse } from "@/utilities/cms";

export const prerender = false;

// The CMS checks the local Monday window and deduplicates by recipient and week.
export const GET: APIRoute = async ({ request }) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) return jsonResponse({ ok: false }, 503);
  if (request.headers.get("Authorization") !== `Bearer ${secret}`) {
    return jsonResponse({ ok: false }, 401);
  }
  try {
    const result = await fetch(`${CMS_URL}/api/weekly-alerts/deliver`, {
      method: "POST",
      headers: {
        Authorization: `service-accounts API-Key ${import.meta.env.PAYLOAD_API_KEY}`,
      },
    });
    const { sent, failed } = await result.json();
    return jsonResponse({ sent, failed }, result.status);
  } catch {
    return jsonResponse({ ok: false }, 502);
  }
};
