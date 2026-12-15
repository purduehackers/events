export type AlertOptions = {
  useHistory: boolean;
  workshops: boolean;
  shows: boolean;
};
export type NotificationOptions = AlertOptions & {
  active: boolean;
  confirmations: boolean;
  reminders: boolean;
  updates: boolean;
};
export type NotificationStatus = NotificationOptions & {
  series: { id: number; name: string; muted: boolean }[];
};
export type AlertRequest =
  | ({
      action: "settings";
      token: string;
      mutedSeries: number[];
    } & NotificationOptions)
  | { action: "request"; email: string }
  | { action: "status" | "stop" | "disable"; token: string }
  | ({ action: "save"; token: string } & AlertOptions);

export function weekly(body: {
  action: "status";
  token: string;
}): Promise<NotificationStatus>;
export function weekly(body: AlertRequest): Promise<{ ok: boolean }>;
export async function weekly(body: AlertRequest) {
  const res = await fetch("/api/weekly", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(res.status === 400 ? "invalid" : "unavailable");
  return res.json();
}
