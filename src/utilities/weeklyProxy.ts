import { CMS_URL } from "./constants";
import { jsonResponse } from "./cms";
import type { AlertRequest } from "./weekly";

export const validToken = (token: unknown): token is string =>
  typeof token === "string" && /^[a-f0-9]{64}$/.test(token);

export async function postPreferences(data: AlertRequest) {
  try {
    const res = await fetch(`${CMS_URL}/api/weekly-alerts/preferences`, {
      method: "POST",
      headers: {
        Authorization: `service-accounts API-Key ${import.meta.env.PAYLOAD_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
    });
    if (res.ok) {
      if (data.action !== "status") return jsonResponse({ ok: true });
      const {
        active,
        useHistory,
        workshops,
        shows,
        confirmations,
        reminders,
        updates,
        series,
      } = await res.json();
      return jsonResponse({
        active,
        useHistory,
        workshops,
        shows,
        confirmations,
        reminders,
        updates,
        series: series?.map(
          ({
            id,
            name,
            muted,
          }: {
            id: number;
            name: string;
            muted: boolean;
          }) => ({ id, name, muted }),
        ),
      });
    }
    return jsonResponse({ ok: false }, res.status === 400 ? 400 : 502);
  } catch {
    return jsonResponse({ ok: false }, 502);
  }
}
