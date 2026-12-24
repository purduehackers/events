import { format } from "date-fns";
import type { EventType } from "@/types";
import { SITE_URL } from "@/utilities/constants";
import {
  getCategorySlug,
  getLocalizedEventTimes,
  truncate,
} from "@/utilities/helpers";

export const DEFAULT_PAGE_TITLE = "Events - Purdue Hackers";
export const DEFAULT_PAGE_DESCRIPTION = "Check out all the events we host!";
export const ORGANIZATION_NAME = "Purdue Hackers";
export const ORGANIZATION_URL = "https://www.purduehackers.com/";
export const META_DESCRIPTION_MAX_CHARS = 160;
export const JSON_LD_DESCRIPTION_MAX_CHARS = 500;

export function collapseText(text: string): string {
  return text
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function toAbsoluteUrl(url: string, base: string = SITE_URL): string {
  return new URL(url, base).toString();
}

export function eventPageTitle(eventName: string): string {
  return `${eventName} | Purdue Hackers Events`;
}

export function eventCanonicalPath(event: Pick<EventType, "eventType" | "slug">): string {
  return `/events/${getCategorySlug(event.eventType)}/${event.slug}`;
}

export function eventCanonicalUrl(event: Pick<EventType, "eventType" | "slug">): string {
  return `${SITE_URL}${eventCanonicalPath(event)}`;
}

export function eventMetaDescription(
  event: EventType,
  plaintext?: string | null,
): string {
  const { localizedStart, localizedStartTime, localizedEndTime } =
    getLocalizedEventTimes(event);
  const dateLabel = format(localizedStart, "EEEE, MMMM d, yyyy");
  const timeLabel = event.end
    ? `${localizedStartTime} to ${localizedEndTime} ET`
    : `${localizedStartTime} ET`;
  const location = event.location_name ? ` at ${event.location_name}` : "";
  const lead = `${event.name} on ${dateLabel}, ${timeLabel}${location}.`;
  const body = plaintext ? collapseText(plaintext) : "";
  const combined = body ? `${lead} ${body}` : lead;
  return truncate(collapseText(combined), META_DESCRIPTION_MAX_CHARS);
}

export function isVirtualLocation(locationName?: string | null): boolean {
  if (!locationName) return false;
  return /\b(virtual|zoom|online)\b/i.test(locationName);
}

export function buildEventJsonLd(options: {
  event: EventType;
  description?: string | null;
  imageUrl?: string | null;
}): Record<string, unknown> {
  const { event, description, imageUrl } = options;
  const url = eventCanonicalUrl(event);
  const trimmedDescription = description
    ? truncate(collapseText(description), JSON_LD_DESCRIPTION_MAX_CHARS)
    : undefined;
  const virtual = isVirtualLocation(event.location_name);

  const location = event.location_name
    ? virtual
      ? {
          "@type": "VirtualLocation",
          url: event.location_url || url,
        }
      : {
          "@type": "Place",
          name: event.location_name,
          ...(event.location_url ? { url: event.location_url } : {}),
          address: {
            "@type": "PostalAddress",
            addressLocality: "West Lafayette",
            addressRegion: "IN",
            addressCountry: "US",
          },
        }
    : undefined;

  return {
    "@context": "https://schema.org",
    "@type": "Event",
    name: event.name,
    startDate: event.start,
    ...(event.end ? { endDate: event.end } : {}),
    eventAttendanceMode: virtual
      ? "https://schema.org/OnlineEventAttendanceMode"
      : "https://schema.org/OfflineEventAttendanceMode",
    eventStatus: "https://schema.org/EventScheduled",
    ...(location ? { location } : {}),
    ...(imageUrl ? { image: [toAbsoluteUrl(imageUrl)] } : {}),
    ...(trimmedDescription ? { description: trimmedDescription } : {}),
    organizer: {
      "@type": "Organization",
      name: ORGANIZATION_NAME,
      url: ORGANIZATION_URL,
    },
    url,
    isAccessibleForFree: true,
    offers: {
      "@type": "Offer",
      price: 0,
      priceCurrency: "USD",
      availability: "https://schema.org/InStock",
      url,
    },
  };
}
