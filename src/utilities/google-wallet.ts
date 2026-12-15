import { createHash, createSign } from "node:crypto";
import { TZDate } from "@date-fns/tz";
import { format } from "date-fns";

const EVENT_TZ = "America/Indiana/Indianapolis";

function formatEventDateTime(date: Date | string): string {
  return format(new TZDate(new Date(date), EVENT_TZ), "yyyy-MM-dd'T'HH:mm:ssXXX");
}

// Passes wear the site's category colors — matching the Apple Wallet palette.
export const GOOGLE_PASS_COLORS: Record<string, string> = {
  "hack-night": "#fdd34a",
  workshop: "#efb9ff",
  show: "#ffa600",
  default: "#7d3bff",
};

export interface GoogleWalletPassInput {
  issuerId: string;
  serviceAccountEmail: string;
  privateKey: string;
  event: {
    name: string;
    slug: string;
    category: string;
    start: string;
    end: Date;
    locationName?: string | null;
    eventUrl: string;
    directionsUrl?: string | null;
    coverUrl?: string | null;
    logoUrl?: string | null;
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
  const classId = `${issuerId}.ph-event-${safeSlug}`;
  const objectId = guest
    ? `${issuerId}.ph-ticket-${safeSlug}-${createHash("sha256").update(guest).digest("hex").slice(0, 8)}`
    : `${issuerId}.ph-ticket-${safeSlug}`;

  const startIso = new Date(event.start).toISOString();
  const expirationIso = new Date(event.end.getTime() + 24 * 60 * 60 * 1000).toISOString();
  const localStart = formatEventDateTime(event.start);
  const localEnd = formatEventDateTime(event.end);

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
    hexBackgroundColor: GOOGLE_PASS_COLORS[event.category] ?? GOOGLE_PASS_COLORS.default,
    dateTime: {
      start: localStart,
      end: localEnd,
    },
    linksModuleData: { uris },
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
    ...(guest ? { ticketHolderName: guest } : {}),
    ...(isPublicHttpsUrl(event.coverUrl)
      ? {
          heroImage: {
            sourceUri: { uri: event.coverUrl },
            contentDescription: {
              defaultValue: { language: "en-US", value: event.name },
            },
          },
        }
      : {}),
    barcode: {
      type: "QR_CODE",
      value: event.eventUrl,
      alternateText: event.slug,
    },
    validTimeInterval: {
      start: { date: startIso },
      end: { date: expirationIso },
    },
    textModulesData: [
      { id: "host", header: "Host", body: "Purdue Hackers" },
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
