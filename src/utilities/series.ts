export interface SeriesDate {
  id: number;
  name: string;
  start: string;
  cancelToken: string;
  automatic: 0 | 1;
}

export type Subscription =
  | { active: false }
  | { active: true; seriesId: number; name: string; dates: SeriesDate[] };

export async function requestSeries(
  token: string,
  action: "status" | "stop",
): Promise<Subscription> {
  const response = await fetch("/api/rsvps/series", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, action }),
  });
  if (!response.ok) throw new Error("Couldn't access recurring RSVPs.");
  return response.json();
}

export async function cancelDate(token: string) {
  const response = await fetch("/api/rsvps/cancel", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  if (!response.ok) throw new Error("Couldn't cancel RSVP.");
}
