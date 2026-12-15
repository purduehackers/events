export const prerender = false;

import type { APIRoute } from "astro";
import { jsonResponse } from "@/utilities/cms";
import { isAuthConfigured, readSession } from "@/utilities/auth";

export const GET: APIRoute = async ({ request }) => {
  const configured = isAuthConfigured();
  const session = configured ? readSession(request.headers.get("cookie")) : null;

  return jsonResponse(
    {
      configured,
      user: session
        ? {
            sub: session.sub,
            email: session.email,
            emailVerified: session.emailVerified,
            name: session.name,
            ...(session.picture ? { picture: session.picture } : {}),
          }
        : null,
    },
    200,
    "private, no-store",
  );
};
