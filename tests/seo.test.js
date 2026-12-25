import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  ORGANIZATION_URL,
  buildEventJsonLd,
  eventCanonicalUrl,
  eventMetaDescription,
  eventPageTitle,
  isVirtualLocation,
  toAbsoluteUrl,
} from "../src/utilities/seo.ts";

const sampleEvent = {
  id: "1",
  name: "Hack Night 7.13",
  slug: "7.13",
  published: true,
  eventType: "hack-night",
  start: "2027-01-16T01:00:00.000Z",
  end: "2027-01-16T07:00:00.000Z",
  location_name: "HIVE (BHEE 270/280)",
  location_url: "https://maps.example/hive",
  stats: [],
  description: {},
  images: [],
  updatedAt: "2026-12-12T23:32:30.383Z",
  createdAt: "2026-12-12T23:32:30.383Z",
};

describe("event SEO helpers", () => {
  test("builds a specific event page title", () => {
    expect(eventPageTitle("Hack Night 7.13")).toBe(
      "Hack Night 7.13 | Purdue Hackers Events",
    );
  });

  test("builds a canonical event URL on the events site", () => {
    expect(eventCanonicalUrl(sampleEvent)).toBe(
      "https://events.purduehackers.com/events/hack-night/7.13",
    );
  });

  test("builds a clean event meta description from real event data", () => {
    const description = eventMetaDescription(
      sampleEvent,
      "Every Friday night, we run Hack Night in the HIVE.",
    );
    expect(description.startsWith("Hack Night 7.13 on Friday, January 15, 2027")).toBe(
      true,
    );
    expect(description).toContain("HIVE (BHEE 270/280)");
    expect(description).not.toContain("\n");
    expect(description.length).toBeLessThanOrEqual(160);
  });

  test("emits Event JSON-LD with the Purdue Hackers organization URL", () => {
    const jsonLd = buildEventJsonLd({
      event: sampleEvent,
      description: "Weekly Hack Night in the HIVE.",
      imageUrl: "https://cms.purduehackers.com/api/media/file/poster.png",
    });

    expect(jsonLd["@type"]).toBe("Event");
    expect(jsonLd.name).toBe("Hack Night 7.13");
    expect(jsonLd.startDate).toBe("2027-01-15T20:00:00-05:00");
    expect(jsonLd.endDate).toBe("2027-01-16T02:00:00-05:00");
    expect(jsonLd.eventStatus).toBe("https://schema.org/EventScheduled");
    expect(jsonLd.eventAttendanceMode).toBe(
      "https://schema.org/OfflineEventAttendanceMode",
    );
    expect(jsonLd.url).toBe(
      "https://events.purduehackers.com/events/hack-night/7.13",
    );
    expect(jsonLd.description).toBe("Weekly Hack Night in the HIVE.");
    expect(jsonLd.organizer).toEqual({
      "@type": "Organization",
      name: "Purdue Hackers",
      url: ORGANIZATION_URL,
    });
    expect(jsonLd.performer).toEqual({
      "@type": "Organization",
      name: "Purdue Hackers",
      url: ORGANIZATION_URL,
    });
    expect(jsonLd.offers).toEqual({
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
      availability: "https://schema.org/InStock",
      url: "https://events.purduehackers.com/events/hack-night/7.13",
    });
    expect(jsonLd.isAccessibleForFree).toBe(true);
    expect(jsonLd.location).toMatchObject({
      "@type": "Place",
      name: "HIVE (BHEE 270/280)",
    });
    expect(jsonLd.image).toEqual([
      "https://cms.purduehackers.com/api/media/file/poster.png",
    ]);
  });

  test("uses a Luma registration URL for offers when the event has one", () => {
    const jsonLd = buildEventJsonLd({
      event: {
        ...sampleEvent,
        luma_url: "https://luma.com/52wue3d4",
      },
    });
    expect(jsonLd.offers).toMatchObject({
      url: "https://luma.com/52wue3d4",
      price: "0",
    });
  });

  test("marks virtual events as online", () => {
    expect(isVirtualLocation("Virtual (Zoom)")).toBe(true);
    const jsonLd = buildEventJsonLd({
      event: {
        ...sampleEvent,
        location_name: "Virtual (Zoom)",
        location_url: "https://purdue.zoom.us/j/123",
      },
    });
    expect(jsonLd.eventAttendanceMode).toBe(
      "https://schema.org/OnlineEventAttendanceMode",
    );
    expect(jsonLd.location).toEqual({
      "@type": "VirtualLocation",
      url: "https://purdue.zoom.us/j/123",
    });
  });

  test("omits placeholder venue names and still emits a Place from the map URL", () => {
    const jsonLd = buildEventJsonLd({
      event: {
        ...sampleEvent,
        location_name: "RSVP to see location",
        location_url: "https://maps.app.goo.gl/example",
      },
    });
    expect(jsonLd.location).toEqual({
      "@type": "Place",
      url: "https://maps.app.goo.gl/example",
      address: {
        "@type": "PostalAddress",
        addressLocality: "West Lafayette",
        addressRegion: "IN",
        addressCountry: "US",
      },
    });
  });

  test("emits a Place when only a map URL is available", () => {
    const jsonLd = buildEventJsonLd({
      event: {
        ...sampleEvent,
        location_name: "",
        location_url: "https://goo.gl/maps/example",
      },
    });
    expect(jsonLd.location).toMatchObject({
      "@type": "Place",
      url: "https://goo.gl/maps/example",
    });
    expect(jsonLd.location.name).toBeUndefined();
  });

  test("resolves relative image paths against the events origin", () => {
    expect(toAbsoluteUrl("/_astro/og.png")).toBe(
      "https://events.purduehackers.com/_astro/og.png",
    );
  });
});

describe("shared layout links", () => {
  test("footer links to The Makerspace and keeps current venue names", () => {
    const footer = readFileSync(resolve("src/components/Footer.astro"), "utf8");
    const layout = readFileSync(resolve("src/layouts/Layout.astro"), "utf8");
    const navbar = readFileSync(resolve("src/components/Navbar.astro"), "utf8");

    expect(footer).toContain("https://makerspace.purduehackers.com");
    expect(footer).toContain("The Makerspace");
    expect(footer).not.toContain("HIVE Makerspace");
    expect(footer).not.toContain("Bechtel");
    expect(layout).not.toContain("HIVE Makerspace");
    expect(layout).not.toContain("Bechtel");
    expect(navbar).not.toContain("HIVE Makerspace");
    expect(navbar).not.toContain("Bechtel");
  });
});

describe("crawler files", () => {
  test("llms.txt uses the current Hack Night location and Discord invite", () => {
    const llms = readFileSync(resolve("public/llms.txt"), "utf8");
    expect(llms).toContain("HIVE (BHEE 270/280)");
    expect(llms).toContain("465 Northwestern Ave, West Lafayette, IN 47907");
    expect(llms).toContain("120+");
    expect(llms).toContain("3,000+");
    expect(llms).toContain("https://discord.gg/phack");
    expect(llms).toContain("https://makerspace.purduehackers.com");
    expect(llms).toContain("https://grants.purduehackers.com");
    expect(llms).toContain("The Afterhours Foundation, Inc.");
    expect(llms).toContain("phackers@purdue.edu");
    expect(llms).toContain("https://www.purduehackers.com/");
    expect(llms).not.toContain("Bechtel Center),");
    expect(llms).not.toMatch(/Weekly Hack Nights \(Fridays 8pm ET,\s*Bechtel Center\)/);
  });

  test("robots.txt allows search and AI crawlers and points at the sitemap", () => {
    const robots = readFileSync(resolve("public/robots.txt"), "utf8");
    for (const agent of [
      "GPTBot",
      "OAI-SearchBot",
      "ClaudeBot",
      "PerplexityBot",
      "Google-Extended",
    ]) {
      expect(robots).toContain(`User-agent: ${agent}`);
    }
    expect(robots).toContain("Allow: /");
    expect(robots).toContain(
      "Sitemap: https://events.purduehackers.com/sitemap.xml",
    );
  });
});
