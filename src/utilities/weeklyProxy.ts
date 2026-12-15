import { CMS_URL } from "./constants";
import { jsonResponse } from "./cms";
import type { AlertRequest, NotificationOptions } from "./weekly";

export type ProxyAlertRequest =
  | AlertRequest
  | { action: "authenticated-status"; email: string }
  | ({
      action: "authenticated-settings";
      email: string;
      mutedSeries: number[];
    } & NotificationOptions);

export const validToken = (token: unknown): token is string =>
  typeof token === "string" && /^[a-f0-9]{64}$/.test(token);

export async function postPreferences(
  data: ProxyAlertRequest,
  cacheControl = "no-store",
) {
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
      if (data.action !== "status" && data.action !== "authenticated-status") {
        return jsonResponse({ ok: true }, 200, cacheControl);
      }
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
      return jsonResponse(
        {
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
        },
        200,
        cacheControl,
      );
    }
    console.error(
      `[weeklyProxy] CMS preferences ${data.action} failed with HTTP ${res.status}`,
    );
    return jsonResponse(
      { ok: false },
      res.status === 400 ? 400 : 502,
      cacheControl,
    );
  } catch {
    console.error(`[weeklyProxy] CMS preferences ${data.action} request threw`);
    return jsonResponse({ ok: false }, 502, cacheControl);
  }
}
