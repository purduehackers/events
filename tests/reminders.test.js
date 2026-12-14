import { expect, test } from "bun:test";
import { GET } from "../src/pages/api/cron/reminders";

test("cron requires its own secret and only requests recurring reminders", async () => {
  const fetchImpl = globalThis.fetch;
  const original = process.env.CRON_SECRET;
  const call = (key) =>
    GET({
      request: new Request("https://events.example.org/api/cron/reminders", {
        headers: { Authorization: "Bearer " + key },
      }),
    });
  const calls = [];
  globalThis.fetch = async (url, { method }) => {
    calls.push([new URL(url).pathname, new URL(url).search, method]);
    return Response.json({ eventsInWindow: 0, processed: [] });
  };
  try {
    delete process.env.CRON_SECRET;
    expect((await call("undefined")).status).toBe(503);
    process.env.CRON_SECRET = crypto.randomUUID();
    expect((await call("invalid")).status).toBe(401);
    expect(calls).toHaveLength(0);
    const response = await call(process.env.CRON_SECRET);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(calls).toEqual([["/api/events/send-reminders", "?scope=series", "POST"]]);
  } finally {
    globalThis.fetch = fetchImpl;
    if (original === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = original;
  }
});
