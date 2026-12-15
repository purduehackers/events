import type { APIRoute } from "astro";
import { jsonResponse } from "@/utilities/cms";
import { postPreferences, validToken } from "@/utilities/weeklyProxy";

export const prerender = false;

// The CMS enforces a persistent cooldown per inbox. Also limit bursts from a
// single client on this instance without writing IP addresses to the database.
const requests = new Map<string, { until: number; count: number }>();
function limited(ip: string) {
  const now = Date.now();
  if (requests.size > 1000) {
    for (const [key, entry] of requests)
      if (entry.until <= now) requests.delete(key);
  }
  const entry = requests.get(ip);
  if (entry && entry.until > now) return ++entry.count > 8;
  requests.set(ip, { until: now + 60_000, count: 1 });
  return false;
}

export const POST: APIRoute = async ({ request, clientAddress }) => {
  const invalid = () => jsonResponse({ ok: false }, 400);
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return invalid();
  const body = await request.json().catch(() => null);
  const { action, email, token, useHistory, workshops, shows } = body ?? {};
  if (action === "request") {
    if (
      typeof email !== "string" ||
      email.length > 254 ||
      !/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(email.trim())
    )
      return invalid();
    if (limited(clientAddress)) return jsonResponse({ ok: false }, 429);
    return postPreferences({ action, email: email.trim() });
  }
  if (!validToken(token)) return invalid();
  if (action === "status" || action === "stop" || action === "disable") {
    return postPreferences({ action, token });
  }
  if (
    action === "save" &&
    [useHistory, workshops, shows].every((v) => typeof v === "boolean") &&
    (useHistory || workshops || shows)
  ) {
    return postPreferences({ action, token, useHistory, workshops, shows });
  }
  return invalid();
};
