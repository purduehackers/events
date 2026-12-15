import { test, expect, afterEach } from "bun:test";
import { POST } from "../src/pages/api/weekly/index";
import { POST as stop } from "../src/pages/api/weekly/unsubscribe";
import { GET } from "../src/pages/api/cron/weekly";

const original = globalThis.fetch;
const secret = process.env.CRON_SECRET;
afterEach(() => {
  globalThis.fetch = original;
  if (secret === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = secret;
});
const token = "f".repeat(64);
const call = (body) =>
  POST({
    clientAddress: "127.0.0.1",
    request: new Request("https://example.org/api/weekly", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  });

test("weekly link requests cannot set consent or reveal a credential", async () => {
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push(JSON.parse(options.body));
    return Response.json({
      ok: true,
      token,
      email: "private@example.org",
      active: true,
    });
  };
  expect((await call({ action: "deliver" })).status).toBe(400);
  expect(
    (await call({ action: "request", email: "a@example.org,evil@example.org" }))
      .status,
  ).toBe(400);
  expect((await call({ action: "save", token: "invalid" })).status).toBe(400);
  expect(
    (
      await call({
        action: "save",
        token,
        useHistory: false,
        workshops: false,
        shows: false,
      })
    ).status,
  ).toBe(400);
  const response = await call({
    action: "request",
    email: " person@example.org ",
    active: true,
    confirmedAt: "now",
    token,
  });
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ ok: true });
  expect(calls).toEqual([{ action: "request", email: "person@example.org" }]);
  expect(await (await call({ action: "status", token })).json()).toEqual({
    active: true,
  });
});

test("only a valid one-click POST stops an alert", async () => {
  const url = new URL(
    "https://example.org/api/weekly/unsubscribe?token=" + token,
  );
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    calls.push(JSON.parse(opts.body));
    return Response.json({ ok: true });
  };
  const post = (body) =>
    stop({
      url,
      request: new Request(url, {
        method: "POST",
        body: new URLSearchParams(body),
      }),
    });
  expect((await post({})).status).toBe(400);
  expect((await post({ "List-Unsubscribe": "One-Click" })).status).toBe(200);
  expect(calls).toEqual([{ action: "stop", token }]);
});

test("the scheduled job does not accept audience or clock overrides", async () => {
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    calls.push([new URL(url).pathname, opts.method, opts.body]);
    return Response.json({ sent: 0, failed: 0 });
  };
  const tick = (key) =>
    GET({
      request: new Request("https://example.org/api/cron/weekly?force=true", {
        headers: { Authorization: "Bearer " + key },
      }),
    });
  delete process.env.CRON_SECRET;
  expect((await tick("undefined")).status).toBe(503);
  process.env.CRON_SECRET = crypto.randomUUID();
  expect((await tick("wrong")).status).toBe(401);
  expect((await tick(process.env.CRON_SECRET)).status).toBe(200);
  expect(calls).toEqual([["/api/weekly-alerts/deliver", "POST", undefined]]);
});

test("notification settings require a complete selection and never expose RSVP credentials", async () => {
  const calls = [];
  const options = {
    active: false,
    useHistory: true,
    shows: false,
    workshops: false,
    confirmations: false,
    updates: true,
    reminders: true,
  };
  globalThis.fetch = async (url, init) => {
    calls.push(JSON.parse(init.body));
    return Response.json({
      ...options,
      email: "private@example.org",
      series: [{ id: 1, name: "Hack Night", muted: true, token }],
    });
  };
  const settings = { ...options, action: "settings", token, mutedSeries: [1] };
  expect((await call({ ...settings, token: undefined })).status).toBe(400);
  expect((await call({ ...settings, updates: undefined })).status).toBe(400);
  expect((await call({ ...settings, mutedSeries: ["1"] })).status).toBe(400);
  expect(
    (await call({ ...settings, active: true, useHistory: false })).status,
  ).toBe(400);
  expect(
    await (
      await call({ ...settings, stop: true, email: "test@example.org" })
    ).json(),
  ).toEqual({ ok: true });
  expect(calls).toEqual([settings]);
  expect(await (await call({ action: "status", token })).json()).toEqual({
    ...options,
    series: [{ id: 1, name: "Hack Night", muted: true }],
  });
});
