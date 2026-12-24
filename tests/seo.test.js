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
    expect(jsonLd.startDate).toBe(sampleEvent.start);
    expect(jsonLd.endDate).toBe(sampleEvent.end);
    expect(jsonLd.url).toBe(
      "https://events.purduehackers.com/events/hack-night/7.13",
    );
    expect(jsonLd.organizer).toEqual({
      "@type": "Organization",
      name: "Purdue Hackers",
      url: ORGANIZATION_URL,
    });
    expect(jsonLd.location).toMatchObject({
      "@type": "Place",
      name: "HIVE (BHEE 270/280)",
    });
    expect(jsonLd.image).toEqual([
      "https://cms.purduehackers.com/api/media/file/poster.png",
    ]);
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

  test("resolves relative image paths against the events origin", () => {
    expect(toAbsoluteUrl("/_astro/og.png")).toBe(
      "https://events.purduehackers.com/_astro/og.png",
    );
  });
});

describe("crawler files", () => {
  test("llms.txt uses the current Hack Night location and Discord invite", () => {
    const llms = readFileSync(resolve("public/llms.txt"), "utf8");
    expect(llms).toContain("HIVE (BHEE 270/280)");
    expect(llms).toContain("https://discord.gg/phack");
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
