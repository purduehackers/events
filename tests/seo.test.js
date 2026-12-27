import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import legacyRedirects from "../src/legacy-redirects.mjs";

import {
  ORGANIZATION_URL,
  buildEventJsonLd,
  eventCanonicalUrl,
  eventMetaDescription,
  eventPageTitle,
  eventDescriptionContent,
  isVirtualLocation,
  toAbsoluteUrl,
} from "../src/utilities/seo.ts";

const beforeEvent = new Date("2027-01-01T00:00:00Z");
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
    expect(eventPageTitle(sampleEvent)).toBe(
      "Hack Night 7.13 | Purdue Hackers Events",
    );
  });

  test("distinguishes returning events using the West Lafayette date", () => {
    const workshop = { ...sampleEvent, name: "Sound Galaxy Workshop", eventType: "workshop" };
    expect(eventPageTitle(workshop)).toBe("Sound Galaxy Workshop (Jan 15, 2027) | Purdue Hackers Events");
    expect(eventPageTitle({ ...workshop, name: "Spring 2027 Callout" })).toBe("Spring 2027 Callout | Purdue Hackers Events");
  });

  test("nests rich text headings below the title without changing CMS content", () => {
    const children = [{ type: "heading", tag: "h1" }, { type: "heading", tag: "h2" }, { type: "paragraph" }];
    const content = { root: { children } };
    const nested = eventDescriptionContent(content);
    expect(nested.root.children.map((node) => node.tag)).toEqual(["h2", "h3", undefined]);
    expect(children[0].tag).toBe("h1");
    expect(eventDescriptionContent(nested)).toBe(nested);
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
    expect(description).toContain("BHEE 270/280");
    expect(description).not.toMatch(/\bHIVE\b/i);
    expect(description).not.toContain("\n");
    expect(description.length).toBeLessThanOrEqual(160);
  });

  test("uses each room once and includes the invitation from the weekly description", () => {
    const text = "Every Friday night, we run Hack Night: a pop-up makerspace at the HIVE (BHEE 270/280). Bring a project, a friend, or just yourself — we provide space, power, and snacks to hack alongside other builders.";
    expect(eventMetaDescription(sampleEvent, text)).toBe(
      "Hack Night 7.13 on Friday, January 15, 2027, 8 PM to 2 AM ET at BHEE 270/280. Bring a project or a friend. We provide space, power, and snacks.",
    );
    const custom = { ...sampleEvent, start: "2027-01-16T01:15:00.000Z", end: null };
    const description = eventMetaDescription(custom, "Try soldering. " + "Workshop ".repeat(25));
    expect(description).toContain("8:15 PM ET at BHEE 270/280. Try soldering.");
    expect(description).toEndWith("Workshop…");
    expect(description.length).toBeLessThanOrEqual(160);
    expect(description).not.toContain("snacks");
  });

  test("emits Event JSON-LD with the Purdue Hackers organization URL", () => {
    const jsonLd = buildEventJsonLd({
      now: beforeEvent,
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
    expect(jsonLd.description).toBe("Weekly Hack Night in Brown Family Hall.");
    expect(jsonLd.organizer).toEqual({
      "@type": "Organization",
      "@id": "https://www.purduehackers.com/#organization",
      name: "Purdue Hackers",
      url: ORGANIZATION_URL,
    });
    expect(jsonLd.performer).toEqual({
      "@type": "Organization",
      "@id": "https://www.purduehackers.com/#organization",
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
      name: "BHEE 270/280",
      address: { streetAddress: "465 Northwestern Ave", postalCode: "47907" },
    });
    expect(jsonLd.image).toEqual([
      "https://cms.purduehackers.com/api/media/file/poster.png",
    ]);
  });

  test("preserves earlier venues, room changes and other event types", () => {
    for (const [location_name, name] of [
      ["LWSN B151", "LWSN B151"],
      ["The HIVE (BHEE 270 and 280)", "BHEE 270 and 280"],
      ["Brown Family Hall, BHEE 280N", "Brown Family Hall, BHEE 280N"],
    ]) {
      const event = { ...sampleEvent, location_name };
      expect(buildEventJsonLd({ event }).location.name).toBe(name);
      expect(eventMetaDescription(event, "")).toContain(name);
    }
    const event = { ...sampleEvent, eventType: "workshop", location_name: "Visiting studio" };
    expect(buildEventJsonLd({ event }).location.name).toBe("Visiting studio");
  });

  test("uses a Luma registration URL for offers when the event has one", () => {
    const jsonLd = buildEventJsonLd({
      now: beforeEvent,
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
      now: beforeEvent,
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
      now: beforeEvent,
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
      now: beforeEvent,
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
    expect(llms).toContain("BHEE 270/280");
    expect(llms).not.toMatch(/\bHIVE\b/i);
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

describe("historical events and evergreen pages", () => {
  test("only upcoming events offer registration", () => {
    const past = buildEventJsonLd({ event: sampleEvent, now: new Date(sampleEvent.end) });
    expect(past.offers).toBeUndefined();
    expect(past.location.address.streetAddress).toBe("465 Northwestern Ave");
    const moved = buildEventJsonLd({
      event: { ...sampleEvent, location_name: "Lawson Commons" },
      now: beforeEvent,
    });
    expect(moved.location.address.streetAddress).toBeUndefined();
  });

  test("the public sitemap uses the same canonical URLs as event pages", () => {
    const sitemap = readFileSync("src/pages/sitemap.xml.ts", "utf8");
    expect(sitemap).toContain("eventCanonicalUrl(event)");
    expect(sitemap).toContain("fetchEventsFromCMS(params)");
    expect(sitemap).toContain("status: 503");
  });
});

describe("legacy event URLs", () => {
  test("preserves unusual event numbers and routes each workshop to the right edition", () => {
    expect(legacyRedirects["/hack-night-3111"]).toBe("/events/hack-night/3.11.1");
    expect(legacyRedirects["/hack-night-30-beta"]).toBe("/events/hack-night/3.0-beta");
    expect(legacyRedirects["/sound-galaxy-2022"]).toBe("/events/workshop/sound-galaxy-fall-2022");
    expect(legacyRedirects["/sound-galaxy-workshop"]).toBe("/events/workshop/sound-galaxy-spring-2024");
  });

  test("only redirects exact flat paths directly to an event", () => {
    for (const [old, target] of Object.entries(legacyRedirects)) {
      expect(old).toMatch(/^\/[a-z0-9-]+$/);
      expect(target).toMatch(/^\/events\/[^/]+\/[^/]+$/);
      expect(legacyRedirects[target]).toBeUndefined();
    }
  });
});
