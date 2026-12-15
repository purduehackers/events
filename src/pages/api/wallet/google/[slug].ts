export const prerender = false;

import type { APIRoute } from "astro";
import { CMS_URL } from "@/utilities/constants";
import { jsonResponse } from "@/utilities/cms";
import { getCategorySlug, getEventEnd } from "@/utilities/helpers";
import { buildGoogleWalletSaveUrl, GOOGLE_PASS_STYLES } from "@/utilities/google-wallet";
import { isGoogleWalletConfigured } from "@/utilities/wallet-config";

export const GET: APIRoute = async ({ params, url }) => {
  const slug = params.slug ?? "";
  if (!/^[a-zA-Z0-9.-]{1,120}$/.test(slug)) {
    return jsonResponse({ error: "Invalid slug" }, 400);
  }
  if (!isGoogleWalletConfigured()) {
    return jsonResponse({ error: "Google Wallet passes are not configured" }, 503);
  }

  // Optional personalization from the RSVP hub's remembered profile
  const guest = (url.searchParams.get("guest") ?? "")
    .replace(/[<>&"\p{Cc}]/gu, "")
    .trim()
    .slice(0, 80);

  try {
    const query = new URLSearchParams({
      "where[slug][equals]": slug,
      "where[published][equals]": "true",
      limit: "1",
      depth: "1",
    });
    const apiKey = import.meta.env.PAYLOAD_API_KEY;
    const cmsRes = await fetch(`${CMS_URL}/api/events?${query.toString()}`, {
      headers: apiKey
        ? { Authorization: `service-accounts API-Key ${apiKey}` }
        : undefined,
    });
    if (!cmsRes.ok) {
      return jsonResponse({ error: "Failed to fetch event" }, 502);
    }
    const data = (await cmsRes.json()) as { docs?: Record<string, unknown>[] };
    const event = data.docs?.[0] as
      | {
          name: string;
          slug: string;
          eventType?: string | null;
          start: string;
          end?: string | null;
          location_name?: string | null;
          location_url?: string | null;
          images?: { image?: { url?: string | null } | null }[] | null;
        }
      | undefined;
    if (!event) {
      return jsonResponse({ error: "Event not found" }, 404);
    }

    const env = import.meta.env as Record<string, string>;
    const category = getCategorySlug(event.eventType ?? "");
    const style = GOOGLE_PASS_STYLES[category] ?? GOOGLE_PASS_STYLES.default!;
    const eventEnd = getEventEnd(event);
    const eventUrl = new URL(`/events/${category}/${event.slug}`, url.origin).toString();
    const directionsUrl =
      event.location_url ||
      (event.location_name
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.location_name)}`
        : null);
    const coverUrl = event.images?.[0]?.image?.url ?? null;
    const isPublicOrigin =
      url.protocol === "https:" &&
      url.hostname !== "localhost" &&
      url.hostname !== "127.0.0.1";
    const logoUrl = isPublicOrigin ? new URL("/wallet-logo.png", url.origin).toString() : null;
    const wideLogoUrl = isPublicOrigin
      ? new URL(
          style.logoVariant === "black"
            ? "/wallet-wide-logo-black.png"
            : "/wallet-wide-logo-yellow.png",
          url.origin,
        ).toString()
      : null;
    const fallbackHeroUrl = isPublicOrigin
      ? new URL(style.heroAsset, url.origin).toString()
      : null;

    const saveUrl = buildGoogleWalletSaveUrl({
      issuerId: env.GOOGLE_WALLET_ISSUER_ID,
      serviceAccountEmail: env.GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL,
      privateKey: env.GOOGLE_WALLET_PRIVATE_KEY,
      event: {
        name: event.name,
        slug: event.slug,
        category,
        eventType: event.eventType,
        start: event.start,
        end: eventEnd,
        locationName: event.location_name,
        eventUrl,
        directionsUrl,
        coverUrl,
        logoUrl,
        wideLogoUrl,
        fallbackHeroUrl,
      },
      ...(guest ? { guest } : {}),
    });

    return new Response(null, {
      status: 302,
      headers: {
        Location: saveUrl,
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return jsonResponse({ error: "Failed to generate Google Wallet pass" }, 500);
  }
};
