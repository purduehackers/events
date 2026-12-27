import { TZDate } from "@date-fns/tz";
import { format } from "date-fns";
import type { EventType } from "@/types";
import { SITE_URL } from "@/utilities/constants";
import {
  getCategorySlug,
  getLocalizedEventTimes,
  truncate,
} from "@/utilities/helpers";

export const DEFAULT_PAGE_TITLE = "Purdue Hackers Events | Hack Nights, workshops and shows";
export const DEFAULT_PAGE_DESCRIPTION = "Find upcoming Hack Nights, workshops and student project showcases at Purdue. See dates, places and RSVPs, or browse photos from past events.";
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

export function eventPageTitle(event: Pick<EventType, "name" | "start" | "eventType">): string {
  // Distinguish repeat workshops without adding a date to numbered Hack Nights.
  const alreadyDated = /\b20\d{2}\b/.test(event.name);
  const date = getCategorySlug(event.eventType) === "hack-night" || alreadyDated
    ? ""
    : " (" + format(new TZDate(event.start, EVENT_TIME_ZONE), "MMM d, yyyy") + ")";
  return `${event.name}${date} | Purdue Hackers Events`;
}

// Keep the event name as the page heading when an editor starts the description with H1.
export function eventDescriptionContent(data: EventType["description"]) {
  const blocks = data.root.children;
  if (!blocks.some((block) => block.type === "heading" && "tag" in block && block.tag === "h1")) return data;
  const children = blocks.map((block) => {
    if (block.type !== "heading" || !("tag" in block) || typeof block.tag !== "string") return block;
    if (!/^h[1-5]$/.test(block.tag)) return block;
    return { ...block, tag: "h" + (Number(block.tag[1]) + 1) };
  });
  return { ...data, root: { ...data.root, children } };
}

export function eventCanonicalPath(event: Pick<EventType, "eventType" | "slug">): string {
  return `/events/${getCategorySlug(event.eventType)}/${event.slug}`;
}

export function eventCanonicalUrl(event: Pick<EventType, "eventType" | "slug">): string {
  return `${SITE_URL}${eventCanonicalPath(event)}`;
}

// Use the room from the event itself. Preserve historic and off-campus locations.
function locationText(event: EventType, text: string): string {
  if (event.eventType !== "hack-night" || !/\bBHEE\b/i.test(event.location_name ?? "")) {
    return text;
  }
  return text
    .replace(/\b(?:the\s+)?(?:Purdue\s+)?HIVE\s*\((BHEE[^)]*)\)/gi, "$1")
    .replace(/\b(?:the\s+)?(?:Purdue\s+)?HIVE\b/gi, "Brown Family Hall");
}

export function eventMetaDescription(
  event: EventType,
  plaintext?: string | null,
): string {
  const { localizedStart, localizedEnd } = getLocalizedEventTimes(event);
  const dateLabel = format(localizedStart, "EEEE, MMMM d, yyyy");
  const time = (date: TZDate) => format(date, date.getMinutes() ? "h:mm a" : "h a");
  const timeLabel = localizedEnd
    ? `${time(localizedStart)} to ${time(localizedEnd)} ET`
    : `${time(localizedStart)} ET`;
  const location = event.location_name ? ` at ${locationText(event, event.location_name)}` : "";
  const lead = `${event.name} on ${dateLabel}, ${timeLabel}${location}.`;
  const body = plaintext ? locationText(event, collapseText(plaintext)) : "";
  // The standard introduction repeats the title and room already in the lead.
  const weekly = event.eventType === "hack-night" &&
    body.startsWith("Every Friday night, we run Hack Night") &&
    body.includes("Bring a project, a friend") && body.includes("space, power, and snacks");
  const detail = weekly ? "Bring a project or a friend. We provide space, power, and snacks." : body;
  const combined = collapseText(`${lead} ${detail}`);
  if (combined.length <= META_DESCRIPTION_MAX_CHARS) return combined;
  const excerpt = combined.slice(0, META_DESCRIPTION_MAX_CHARS - 1);
  const lastSpace = excerpt.lastIndexOf(" ");
  return (lastSpace > 0 ? excerpt.slice(0, lastSpace) : excerpt).trimEnd() + "…";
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
    "@id": `${ORGANIZATION_URL}#organization`,
    name: ORGANIZATION_NAME,
    url: ORGANIZATION_URL,
  };
}

export function buildEventJsonLd(options: {
  event: EventType;
  description?: string | null;
  imageUrl?: string | null;
  now?: Date;
}): Record<string, unknown> {
  const { event, description, imageUrl } = options;
  const url = eventCanonicalUrl(event);
  const trimmedDescription = description
    ? truncate(locationText(event, collapseText(description)), JSON_LD_DESCRIPTION_MAX_CHARS)
    : undefined;
  const locationName = locationText(event, event.location_name?.trim() || "");
  const locationUrl = httpUrl(event.location_url);
  const virtual = isVirtualLocation(locationName);
  const physicalName =
    locationName && !isPlaceholderLocationName(locationName)
      ? locationName
      : undefined;
  const registrationOpen = Date.parse(event.start) > (options.now ?? new Date()).getTime();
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
            ...(physicalName && /\bBHEE\b/i.test(physicalName)
              ? { streetAddress: "465 Northwestern Ave", postalCode: "47907" }
              : {}),
            addressLocality: "West Lafayette",
            addressRegion: "IN",
            addressCountry: "US",
          },
        }
      : undefined;

  return {
    "@context": "https://schema.org",
    "@type": "Event",
    "@id": `${url}#event`,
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
    ...(registrationOpen && {
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
        availability: "https://schema.org/InStock",
        url: offerUrl,
      },
    }),
  };
}
