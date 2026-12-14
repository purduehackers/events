import { afterEach, expect, test } from "bun:test";
import { POST as register } from "../src/pages/api/rsvps";
import { POST as series } from "../src/pages/api/rsvps/series";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function post(handler, body) {
  return handler({
    request: new Request("https://events.example.org/api/rsvps", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
}

test("limits signup to guest fields and returns only the new credentials", async () => {
  const requests = [];
  const token = "a".repeat(48);
  globalThis.fetch = async (url, options) => {
    requests.push(JSON.parse(options.body));
    return Response.json(
      { doc: { email: "guest@example.org", cancelToken: "date", seriesToken: token } },
      { status: 201 },
    );
  };
  const response = await post(register, {
    event: "17",
    email: "  guest@example.org ",
    series: 2,
    name: " Guest ",
    autoSubscription: 4,
    subscribeTo: 5,
    cancelToken: "forged",
    cancelled: true,
  });
  expect(response.status).toBe(201);
  expect(requests).toEqual([
    { event: 17, email: "guest@example.org", name: "Guest", subscribeTo: 2 },
  ]);
  expect(await response.json()).toEqual({ doc: { cancelToken: "date", seriesToken: token } });
  expect(response.headers.get("Cache-Control")).toBe("no-store");
});

test("ordinary signups stay one-time and duplicate responses expose no tokens", async () => {
  let sent;
  globalThis.fetch = async (url, options) => {
    sent = JSON.parse(options.body);
    return Response.json(
      { errors: [{ message: "You're already on the list.", token: "private" }] },
      { status: 400 },
    );
  };
  const response = await post(register, { event: 3, email: "guest@example.org" });
  expect(sent).toEqual({ event: 3, email: "guest@example.org" });
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: "You're already on the list." });
});

test("only series credentials and explicit actions reach the management endpoint", async () => {
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push([new URL(url).pathname, JSON.parse(options.body)]);
    return Response.json({ active: false });
  };
  const token = "e".repeat(48);
  expect((await post(series, { token, action: "remove-all" })).status).toBe(400);
  expect((await post(series, { token: "malformed", action: "stop" })).status).toBe(400);
  expect((await post(register, { event: 2, email: "test@example.org", series: {} })).status).toBe(
    400,
  );
  expect(calls).toHaveLength(0);
  for (const action of ["status", "stop"]) {
    const response = await post(series, { token, action, email: "ignored@example.org" });
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(calls.at(-1)).toEqual(["/api/rsvps/series", { token, action }]);
  }
});
