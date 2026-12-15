export const prerender = false;

import type { APIRoute } from "astro";
import { CMS_URL } from "@/utilities/constants";
import { jsonResponse } from "@/utilities/cms";
import { getEventEnd } from "@/utilities/helpers";
import { readSession } from "@/utilities/auth";

interface CmsEventDoc {
  id: number | string;
  name: string;
  slug: string;
  published?: boolean;
  eventType?: string | null;
  start: string;
  end?: string | null;
  location_name?: string | null;
  location_url?: string | null;
  series?: { id: number; name: string } | number | null;
  images?: { image?: { url?: string | null } | null }[] | null;
}

interface CmsRsvpDoc {
  id: number | string;
  createdAt: string;
  cancelToken?: string | null;
  event?: CmsEventDoc | number | string | null;
}

export interface UserRsvpItem {
  rsvpId: number;
  createdAt: string;
  canCancel: boolean;
  event: {
    id: string;
    name: string;
    slug: string;
    eventType: string;
    start: string;
    end: string | null;
    location_name: string | null;
    location_url: string | null;
    imageUrl: string | null;
    series: { id: number; name: string } | null;
  };
}

export const GET: APIRoute = async ({ request, url }) => {
  const session = readSession(request.headers.get("cookie"));
  if (!session) {
    return jsonResponse({ error: "Not signed in" }, 401, "private, no-store");
  }
  if (!session.emailVerified) {
    return jsonResponse({ error: "Verified email required" }, 403, "private, no-store");
  }

  const eventParam = url.searchParams.get("event");
  if (eventParam !== null && !/^[0-9]{1,20}$/.test(eventParam)) {
    return jsonResponse({ error: "Invalid event id" }, 400, "private, no-store");
  }

  const params = new URLSearchParams({
    "where[cancelled][not_equals]": "true",
    "where[or][0][email][equals]": session.email,
    depth: "1",
    limit: "200",
    sort: "-createdAt",
  });
  const lowerEmail = session.email.toLowerCase();
  if (lowerEmail !== session.email) {
    params.set("where[or][1][email][equals]", lowerEmail);
  }
  if (eventParam) {
    params.set("where[event][equals]", eventParam);
  }

  try {
    const cmsRes = await fetch(`${CMS_URL}/api/rsvps?${params.toString()}`, {
      headers: {
        Authorization: `service-accounts API-Key ${import.meta.env.PAYLOAD_API_KEY}`,
      },
    });
    if (!cmsRes.ok) {
      return jsonResponse({ error: "Failed to load RSVPs" }, 502, "private, no-store");
    }

    const data = (await cmsRes.json()) as { docs?: CmsRsvpDoc[] };
    const now = Date.now();
    const seenEventIds = new Set<string>();
    const upcoming: UserRsvpItem[] = [];
    const past: UserRsvpItem[] = [];

    for (const doc of data.docs ?? []) {
      if (!doc.event || typeof doc.event !== "object") continue;
      if (doc.event.published === false) continue;

      const eventId = String(doc.event.id);
      if (seenEventIds.has(eventId)) continue;
      seenEventIds.add(eventId);

      const item: UserRsvpItem = {
        rsvpId: Number(doc.id),
        createdAt: doc.createdAt,
        canCancel: Boolean(doc.cancelToken),
        event: {
          id: eventId,
          name: doc.event.name,
          slug: doc.event.slug,
          eventType: doc.event.eventType ?? "other",
          start: doc.event.start,
          end: doc.event.end ?? null,
          location_name: doc.event.location_name ?? null,
          location_url: doc.event.location_url ?? null,
          imageUrl: doc.event.images?.[0]?.image?.url ?? null,
          series:
            doc.event.series && typeof doc.event.series === "object"
              ? doc.event.series
              : null,
        },
      };

      const endMs = getEventEnd(item.event).getTime();
      if (endMs > now) {
        upcoming.push(item);
      } else {
        past.push(item);
      }
    }

    upcoming.sort(
      (a, b) => new Date(a.event.start).getTime() - new Date(b.event.start).getTime(),
    );
    past.sort(
      (a, b) => new Date(b.event.start).getTime() - new Date(a.event.start).getTime(),
    );

    return jsonResponse({ upcoming, past }, 200, "private, no-store");
  } catch {
    return jsonResponse({ error: "Failed to load RSVPs" }, 502, "private, no-store");
  }
};
