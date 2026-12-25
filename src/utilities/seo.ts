import { TZDate } from "@date-fns/tz";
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
export const EVENT_TIME_ZONE = "America/Indiana/Indianapolis";
export const META_DESCRIPTION_MAX_CHARS = 160;
export const JSON_LD_DESCRIPTION_MAX_CHARS = 500;
const PLACEHOLDER_LOCATION_NAME = /^rsvp to see location$/i;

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

export function isPlaceholderLocationName(locationName?: string | null): boolean {
  if (!locationName) return false;
  return PLACEHOLDER_LOCATION_NAME.test(locationName.trim());
}

export function toEventJsonLdDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return format(new TZDate(date, EVENT_TIME_ZONE), "yyyy-MM-dd'T'HH:mm:ssXXX");
}

function httpUrl(value?: string | null): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function purdueHackersOrganization() {
  return {
    "@type": "Organization",
    name: ORGANIZATION_NAME,
    url: ORGANIZATION_URL,
  };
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
  const locationName = event.location_name?.trim() || "";
  const locationUrl = httpUrl(event.location_url);
  const virtual = isVirtualLocation(locationName);
  const physicalName =
    locationName && !isPlaceholderLocationName(locationName)
      ? locationName
      : undefined;
  const offerUrl = httpUrl(event.luma_url) ?? url;

  const location = virtual
    ? {
        "@type": "VirtualLocation",
        url: locationUrl || url,
      }
    : physicalName || locationUrl
      ? {
          "@type": "Place",
          ...(physicalName ? { name: physicalName } : {}),
          ...(locationUrl ? { url: locationUrl } : {}),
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
    startDate: toEventJsonLdDate(event.start),
    ...(event.end ? { endDate: toEventJsonLdDate(event.end) } : {}),
    eventAttendanceMode: virtual
      ? "https://schema.org/OnlineEventAttendanceMode"
      : "https://schema.org/OfflineEventAttendanceMode",
    eventStatus: "https://schema.org/EventScheduled",
    ...(location ? { location } : {}),
    ...(imageUrl ? { image: [toAbsoluteUrl(imageUrl)] } : {}),
    ...(trimmedDescription ? { description: trimmedDescription } : {}),
    organizer: purdueHackersOrganization(),
    performer: purdueHackersOrganization(),
    url,
    isAccessibleForFree: true,
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
      availability: "https://schema.org/InStock",
      url: offerUrl,
    },
  };
}
