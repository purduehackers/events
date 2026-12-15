import { afterEach, expect, test } from "bun:test";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { GET } from "../src/pages/api/wallet/google/[slug]";

const originalFetch = globalThis.fetch;
const originalEnv = {
  GOOGLE_WALLET_ISSUER_ID: process.env.GOOGLE_WALLET_ISSUER_ID,
  GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL: process.env.GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL,
  GOOGLE_WALLET_PRIVATE_KEY: process.env.GOOGLE_WALLET_PRIVATE_KEY,
};

function restoreEnv() {
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  restoreEnv();
});

const { publicKey, privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

function setTestWalletEnv() {
  process.env.GOOGLE_WALLET_ISSUER_ID = "3388000000023179899";
  process.env.GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL =
    "google-wallet@purduehackers-212319.iam.gserviceaccount.com";
  process.env.GOOGLE_WALLET_PRIVATE_KEY = privateKey.replace(/\n/g, "\\n");
}

function callGet(slug, urlStr) {
  return GET({
    params: { slug },
    url: new URL(urlStr),
  });
}

function decodeJwtAndVerify(token) {
  const parts = token.split(".");
  expect(parts).toHaveLength(3);
  const [encodedHeader, encodedPayload, encodedSig] = parts;
  const verifier = createVerify("RSA-SHA256");
  verifier.update(`${encodedHeader}.${encodedPayload}`);
  verifier.end();
  const isValid = verifier.verify(publicKey, Buffer.from(encodedSig, "base64url"));
  expect(isValid).toBe(true);
  return {
    header: JSON.parse(Buffer.from(encodedHeader, "base64url").toString("utf8")),
    claims: JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8")),
  };
}

const SAMPLE_EVENT = {
  name: "Hack Night 7.13",
  slug: "7.13",
  eventType: "Hack Night",
  start: "2027-01-16T01:00:00.000Z",
  end: "2027-01-16T07:00:00.000Z",
  location_name: "HIVE (BHEE 270/280)",
  location_url: "https://maps.app.goo.gl/gDXHC11FSE8Xk3ff9",
  images: [
    {
      image: {
        url: "https://cms.purduehackers.com/media/hack-night-cover.png",
      },
    },
  ],
};

test("returns 400 for invalid slug", async () => {
  setTestWalletEnv();
  const response = await callGet(
    "bad/slug!",
    "https://events.purduehackers.com/api/wallet/google/bad",
  );
  expect(response.status).toBe(400);
});

test("returns 503 when Google Wallet env vars are missing", async () => {
  delete process.env.GOOGLE_WALLET_ISSUER_ID;
  delete process.env.GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL;
  delete process.env.GOOGLE_WALLET_PRIVATE_KEY;

  const response = await callGet(
    "7.13",
    "https://events.purduehackers.com/api/wallet/google/7.13",
  );
  expect(response.status).toBe(503);
});

test("returns 404 when CMS event is not found", async () => {
  setTestWalletEnv();
  globalThis.fetch = async () => Response.json({ docs: [] }, { status: 200 });

  const response = await callGet(
    "missing-event",
    "https://events.purduehackers.com/api/wallet/google/missing-event",
  );
  expect(response.status).toBe(404);
});

test("returns 302 save link with wideLogo, classTemplateInfo, heroImage, and verified JWT", async () => {
  setTestWalletEnv();
  globalThis.fetch = async () => Response.json({ docs: [SAMPLE_EVENT] }, { status: 200 });

  const response = await callGet(
    "7.13",
    "https://events.purduehackers.com/api/wallet/google/7.13?guest=Lord%20Wamuu",
  );
  expect(response.status).toBe(302);
  expect(response.headers.get("Cache-Control")).toBe("no-store");

  const location = response.headers.get("Location");
  expect(location).toBeTruthy();
  expect(location.startsWith("https://pay.google.com/gp/v/save/")).toBe(true);

  const token = location.slice("https://pay.google.com/gp/v/save/".length);
  const { header, claims } = decodeJwtAndVerify(token);

  expect(header).toEqual({ alg: "RS256", typ: "JWT" });
  expect(claims.iss).toBe("google-wallet@purduehackers-212319.iam.gserviceaccount.com");
  expect(claims.aud).toBe("google");
  expect(claims.typ).toBe("savetowallet");

  const [eventClass] = claims.payload.eventTicketClasses;
  const [eventObject] = claims.payload.eventTicketObjects;

  expect(eventClass.id).toBe("3388000000023179899.ph-event-v2-7.13");
  expect(eventClass.issuerName).toBe("Purdue Hackers");
  expect(eventClass.reviewStatus).toBe("UNDER_REVIEW");
  expect(eventClass.eventName.defaultValue.value).toBe("Hack Night 7.13");
  expect(eventClass.hexBackgroundColor).toBe("#fdd34a");
  expect(eventClass.venue.name.defaultValue.value).toBe("HIVE (BHEE 270/280)");
  expect(eventClass.dateTime).toEqual({
    start: "2027-01-15T20:00:00-05:00",
    end: "2027-01-16T02:00:00-05:00",
  });
  expect(eventClass.logo.sourceUri.uri).toBe(
    "https://events.purduehackers.com/wallet-logo.png",
  );
  expect(eventClass.wideLogo.sourceUri.uri).toBe(
    "https://events.purduehackers.com/wallet-wide-logo-black.png",
  );
  expect(eventClass.heroImage.sourceUri.uri).toBe(
    "https://cms.purduehackers.com/media/hack-night-cover.png",
  );
  expect(eventClass.classTemplateInfo.cardTemplateOverride.cardRowTemplateInfos).toEqual([
    {
      twoItems: {
        startItem: {
          firstValue: { fields: [{ fieldPath: "object.textModulesData['date']" }] },
        },
        endItem: {
          firstValue: { fields: [{ fieldPath: "object.textModulesData['time']" }] },
        },
      },
    },
    {
      twoItems: {
        startItem: {
          firstValue: { fields: [{ fieldPath: "object.textModulesData['guest']" }] },
        },
        endItem: {
          firstValue: { fields: [{ fieldPath: "object.textModulesData['event_type']" }] },
        },
      },
    },
  ]);

  expect(eventObject.id).toMatch(/^3388000000023179899\.ph-ticket-v2-7\.13-[0-9a-f]{8}$/);
  expect(eventObject.classId).toBe("3388000000023179899.ph-event-v2-7.13");
  expect(eventObject.state).toBe("ACTIVE");
  expect(eventObject.ticketHolderName).toBe("Lord Wamuu");
  expect(eventObject.ticketType.defaultValue.value).toBe("Hack Night");
  expect(eventObject.barcode).toEqual({
    type: "QR_CODE",
    value: "https://events.purduehackers.com/events/hack-night/7.13",
  });
  expect(eventObject.textModulesData).toEqual([
    { id: "date", header: "DATE", body: "Fri, Jan 15, 2027" },
    { id: "time", header: "TIME", body: "8:00 PM – 2:00 AM ET" },
    { id: "guest", header: "GUEST", body: "Lord Wamuu" },
    { id: "event_type", header: "EVENT", body: "Hack Night" },
    {
      id: "cancel",
      header: "Can't make it?",
      body: "Cancel anytime from the event page — your spot frees up instantly.",
    },
  ]);
});

test("uses branded fallback hero banner when event has no cover image", async () => {
  setTestWalletEnv();
  const eventWithoutCover = { ...SAMPLE_EVENT, images: [] };
  globalThis.fetch = async () =>
    Response.json({ docs: [eventWithoutCover] }, { status: 200 });

  const response = await callGet(
    "7.13",
    "https://events.purduehackers.com/api/wallet/google/7.13",
  );
  expect(response.status).toBe(302);
  const token = response.headers
    .get("Location")
    .slice("https://pay.google.com/gp/v/save/".length);
  const { claims } = decodeJwtAndVerify(token);

  expect(claims.payload.eventTicketClasses[0].heroImage.sourceUri.uri).toBe(
    "https://events.purduehackers.com/wallet-hero-hack-night.png",
  );
});

test("omits localhost logo, wideLogo, and fallback hero on localhost origin", async () => {
  setTestWalletEnv();
  const eventWithoutCover = { ...SAMPLE_EVENT, images: [] };
  globalThis.fetch = async () =>
    Response.json({ docs: [eventWithoutCover] }, { status: 200 });

  const response = await callGet("7.13", "http://localhost:4321/api/wallet/google/7.13");
  expect(response.status).toBe(302);
  const token = response.headers
    .get("Location")
    .slice("https://pay.google.com/gp/v/save/".length);
  const { claims } = decodeJwtAndVerify(token);

  const [eventClass] = claims.payload.eventTicketClasses;
  const [eventObject] = claims.payload.eventTicketObjects;
  expect(eventClass.logo).toBeUndefined();
  expect(eventClass.wideLogo).toBeUndefined();
  expect(eventClass.heroImage).toBeUndefined();
  expect(eventObject.ticketHolderName).toBeUndefined();
  expect(eventObject.id).toBe("3388000000023179899.ph-ticket-v2-7.13");
});
