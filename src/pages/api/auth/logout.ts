export const prerender = false;

import type { APIRoute } from "astro";
import { buildCookie, SESSION_COOKIE } from "@/utilities/auth";

export const POST: APIRoute = async ({ url }) => {
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "Set-Cookie": buildCookie(SESSION_COOKIE, "", {
        maxAge: 0,
        path: "/",
        secure: url.protocol === "https:",
      }),
    },
  });
};
