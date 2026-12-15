import type { APIRoute } from "astro";
import { jsonResponse } from "@/utilities/cms";
import { postPreferences, validToken } from "@/utilities/weeklyProxy";

export const prerender = false;

// RFC 8058 clients POST the one-click field. A GET by a link scanner is inert.
export const POST: APIRoute = async ({ request, url }) => {
  const token = url.searchParams.get("token");
  const form = await request.formData().catch(() => null);
  if (!validToken(token) || form?.get("List-Unsubscribe") !== "One-Click") {
    return jsonResponse({ ok: false }, 400);
  }
  return postPreferences({ action: "stop", token });
};
