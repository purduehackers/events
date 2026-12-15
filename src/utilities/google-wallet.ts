import { createHash, createSign } from "node:crypto";
import { TZDate } from "@date-fns/tz";
import { format } from "date-fns";

const EVENT_TZ = "America/Indiana/Indianapolis";

export interface GooglePassStyle {
  bg: string;
  logoVariant: "black" | "yellow";
  heroAsset: string;
  label: string;
}

// Passes wear the site's category colors — matching the Apple Wallet palette.
export const GOOGLE_PASS_STYLES: Record<string, GooglePassStyle> = {
  "hack-night": {
    bg: "#fdd34a",
    logoVariant: "black",
    heroAsset: "/wallet-hero-hack-night.png",
    label: "Hack Night",
  },
  workshop: {
    bg: "#efb9ff",
    logoVariant: "black",
    heroAsset: "/wallet-hero-workshop.png",
    label: "Workshop",
  },
  show: {
    bg: "#ffa600",
    logoVariant: "black",
    heroAsset: "/wallet-hero-show.png",
    label: "Show",
  },
  default: {
    bg: "#7d3bff",
    logoVariant: "yellow",
    heroAsset: "/wallet-hero-default.png",
    label: "Purdue Hackers",
  },
};

export const GOOGLE_PASS_COLORS: Record<string, string> = Object.fromEntries(
  Object.entries(GOOGLE_PASS_STYLES).map(([key, style]) => [key, style.bg]),
);

export interface GoogleWalletPassInput {
  issuerId: string;
  serviceAccountEmail: string;
  privateKey: string;
  event: {
    name: string;
    slug: string;
    category: string;
    eventType?: string | null;
    start: string;
    end: Date;
    locationName?: string | null;
    eventUrl: string;
    directionsUrl?: string | null;
    coverUrl?: string | null;
    logoUrl?: string | null;
    wideLogoUrl?: string | null;
    fallbackHeroUrl?: string | null;
  };
  guest?: string;
}

/**
 * Normalizes multiline PEM strings stored in env vars with literal `\n` sequences.
 */
export function normalizePem(value: string): string {
  return value.replace(/\\n/g, "\n");
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function isPublicHttpsUrl(raw?: string | null): raw is string {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname !== "localhost" &&
      parsed.hostname !== "127.0.0.1"
    );
  } catch {
    return false;
  }
}

/**
 * Signs a Google Wallet JWT payload with RS256 using the service account private key.
 */
export function signGoogleWalletJwt(
  claims: Record<string, unknown>,
  privateKeyPem: string,
): string {
  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64UrlEncode(JSON.stringify(claims));
  const signingInput = `${header}.${payload}`;
  const signer = createSign("RSA-SHA256");
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(normalizePem(privateKeyPem)));
  return `${signingInput}.${signature}`;
}

/**
 * Builds a signed "Add to Google Wallet" save URL with inline EventTicketClass and EventTicketObject.
 */
export function buildGoogleWalletSaveUrl(input: GoogleWalletPassInput): string {
  const { issuerId, serviceAccountEmail, privateKey, event, guest } = input;
  const safeSlug = event.slug.replace(/[^a-zA-Z0-9._-]/g, "-") || "event";
  const classId = `${issuerId}.ph-event-v2-${safeSlug}`;
  const objectId = guest
    ? `${issuerId}.ph-ticket-v2-${safeSlug}-${createHash("sha256").update(guest).digest("hex").slice(0, 8)}`
    : `${issuerId}.ph-ticket-v2-${safeSlug}`;

  const style = GOOGLE_PASS_STYLES[event.category] ?? GOOGLE_PASS_STYLES.default!;
  const eventTypeLabel = event.eventType?.trim() || style.label;

  const startIso = new Date(event.start).toISOString();
  const expirationIso = new Date(event.end.getTime() + 24 * 60 * 60 * 1000).toISOString();
  const startTz = new TZDate(new Date(event.start), EVENT_TZ);
  const endTz = new TZDate(event.end, EVENT_TZ);
  const localStart = format(startTz, "yyyy-MM-dd'T'HH:mm:ssXXX");
  const localEnd = format(endTz, "yyyy-MM-dd'T'HH:mm:ssXXX");
  const dateLabel = format(startTz, "EEE, MMM d, yyyy");
  const timeLabel = `${format(startTz, "h:mm a")} – ${format(endTz, "h:mm a")} ET`;

  const heroUrl = isPublicHttpsUrl(event.coverUrl)
    ? event.coverUrl
    : isPublicHttpsUrl(event.fallbackHeroUrl)
      ? event.fallbackHeroUrl
      : null;

  const uris = [
    { uri: event.eventUrl, description: "Event Page", id: "event-page" },
    ...(event.directionsUrl
      ? [{ uri: event.directionsUrl, description: "Directions", id: "directions" }]
      : []),
  ];

  const eventTicketClass: Record<string, unknown> = {
    id: classId,
    issuerName: "Purdue Hackers",
    reviewStatus: "UNDER_REVIEW",
    eventName: {
      defaultValue: {
        language: "en-US",
        value: event.name,
      },
    },
    hexBackgroundColor: style.bg,
    dateTime: {
      start: localStart,
      end: localEnd,
    },
    linksModuleData: { uris },
    classTemplateInfo: {
      cardTemplateOverride: {
        cardRowTemplateInfos: [
          {
            twoItems: {
              startItem: {
                firstValue: {
                  fields: [{ fieldPath: "object.textModulesData['date']" }],
                },
              },
              endItem: {
                firstValue: {
                  fields: [{ fieldPath: "object.textModulesData['time']" }],
                },
              },
            },
          },
          {
            twoItems: {
              startItem: {
                firstValue: {
                  fields: [{ fieldPath: "object.textModulesData['guest']" }],
                },
              },
              endItem: {
                firstValue: {
                  fields: [{ fieldPath: "object.textModulesData['event_type']" }],
                },
              },
            },
          },
        ],
      },
    },
    ...(isPublicHttpsUrl(event.logoUrl)
      ? {
          logo: {
            sourceUri: { uri: event.logoUrl },
            contentDescription: {
              defaultValue: { language: "en-US", value: "Purdue Hackers" },
            },
          },
        }
      : {}),
    ...(isPublicHttpsUrl(event.wideLogoUrl)
      ? {
          wideLogo: {
            sourceUri: { uri: event.wideLogoUrl },
            contentDescription: {
              defaultValue: { language: "en-US", value: "Purdue Hackers" },
            },
          },
        }
      : {}),
    ...(heroUrl
      ? {
          heroImage: {
            sourceUri: { uri: heroUrl },
            contentDescription: {
              defaultValue: { language: "en-US", value: event.name },
            },
          },
        }
      : {}),
    ...(event.locationName
      ? {
          venue: {
            name: { defaultValue: { language: "en-US", value: event.locationName } },
            address: { defaultValue: { language: "en-US", value: event.locationName } },
          },
        }
      : {}),
  };

  const eventTicketObject: Record<string, unknown> = {
    id: objectId,
    classId,
    state: "ACTIVE",
    ticketType: {
      defaultValue: {
        language: "en-US",
        value: eventTypeLabel,
      },
    },
    ...(guest ? { ticketHolderName: guest } : {}),
    barcode: {
      type: "QR_CODE",
      value: event.eventUrl,
    },
    validTimeInterval: {
      start: { date: startIso },
      end: { date: expirationIso },
    },
    textModulesData: [
      { id: "date", header: "DATE", body: dateLabel },
      { id: "time", header: "TIME", body: timeLabel },
      { id: "guest", header: guest ? "GUEST" : "HOST", body: guest || "Purdue Hackers" },
      { id: "event_type", header: "EVENT", body: eventTypeLabel },
      {
        id: "cancel",
        header: "Can't make it?",
        body: "Cancel anytime from the event page — your spot frees up instantly.",
      },
    ],
  };

  const claims = {
    iss: serviceAccountEmail,
    aud: "google",
    typ: "savetowallet",
    iat: Math.floor(Date.now() / 1000),
    payload: {
      eventTicketClasses: [eventTicketClass],
      eventTicketObjects: [eventTicketObject],
    },
  };

  const token = signGoogleWalletJwt(claims, privateKey);
  return `https://pay.google.com/gp/v/save/${token}`;
}
