export const PROFILE_KEY = "ph-rsvp-profile";
const RSVPS_KEY = "ph-rsvps";

export interface Profile {
  email: string;
  name?: string;
}
export interface StoredRsvp {
  at: string;
  email?: string;
  joinedSeries?: boolean;
  cancelToken?: string;
}

export function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage unavailable — the site still works, it just won't remember
  }
}

export function readStoredRsvp(eventId: string): StoredRsvp | null {
  return readJson<Record<string, StoredRsvp>>(RSVPS_KEY)?.[eventId] ?? null;
}

export function writeStoredRsvp(eventId: string, value: StoredRsvp | null) {
  const all = readJson<Record<string, StoredRsvp>>(RSVPS_KEY) ?? {};
  if (value) {
    all[eventId] = value;
  } else {
    delete all[eventId];
  }
  writeJson(RSVPS_KEY, all);
}

// A shared device can have several profiles. Use a token only with the
// address that first received it.
export function seriesKey(seriesId: number, email: string) {
  return `ph-rsvp-series:${seriesId}:${email.trim().toLowerCase()}`;
}

export function forgetCancelledDate(token: string) {
  const all = readJson<Record<string, StoredRsvp>>(RSVPS_KEY) ?? {};
  for (const [id, record] of Object.entries(all)) {
    if (record.cancelToken === token) delete all[id];
  }
  writeJson(RSVPS_KEY, all);
}
