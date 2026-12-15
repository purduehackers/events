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

test("returns 302 save link with verified JWT for production origin and guest name", async () => {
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

  expect(eventClass.id).toBe("3388000000023179899.ph-event-7.13");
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
  expect(eventClass.linksModuleData.uris).toEqual([
    {
      uri: "https://events.purduehackers.com/events/hack-night/7.13",
      description: "Event Page",
      id: "event-page",
    },
    {
      uri: "https://maps.app.goo.gl/gDXHC11FSE8Xk3ff9",
      description: "Directions",
      id: "directions",
    },
  ]);

  expect(eventObject.id).toMatch(/^3388000000023179899\.ph-ticket-7\.13-[0-9a-f]{8}$/);
  expect(eventObject.classId).toBe("3388000000023179899.ph-event-7.13");
  expect(eventObject.state).toBe("ACTIVE");
  expect(eventObject.ticketHolderName).toBe("Lord Wamuu");
  expect(eventObject.barcode).toEqual({
    type: "QR_CODE",
    value: "https://events.purduehackers.com/events/hack-night/7.13",
    alternateText: "7.13",
  });
  expect(eventObject.heroImage.sourceUri.uri).toBe(
    "https://cms.purduehackers.com/media/hack-night-cover.png",
  );
});

test("omits logo on localhost origin", async () => {
  setTestWalletEnv();
  globalThis.fetch = async () => Response.json({ docs: [SAMPLE_EVENT] }, { status: 200 });

  const response = await callGet("7.13", "http://localhost:4321/api/wallet/google/7.13");
  expect(response.status).toBe(302);
  const location = response.headers.get("Location");
  const token = location.slice("https://pay.google.com/gp/v/save/".length);
  const { claims } = decodeJwtAndVerify(token);

  expect(claims.payload.eventTicketClasses[0].logo).toBeUndefined();
  expect(claims.payload.eventTicketObjects[0].ticketHolderName).toBeUndefined();
  expect(claims.payload.eventTicketObjects[0].id).toBe(
    "3388000000023179899.ph-ticket-7.13",
  );
});
