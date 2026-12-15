export const PROFILE_KEY = "ph-rsvp-profile";
export const SAVED_EMAILS_KEY = "ph-rsvp-emails";
const RSVPS_KEY = "ph-rsvps";
const MAX_SAVED_EMAILS = 10;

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

function dedupeEmails(emails: unknown[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of emails) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    out.push(trimmed);
    if (out.length >= MAX_SAVED_EMAILS) break;
  }
  return out;
}

export function readSavedEmails(): string[] {
  const stored = readJson<unknown[]>(SAVED_EMAILS_KEY);
  const profileEmail = readJson<Profile>(PROFILE_KEY)?.email;
  return dedupeEmails([
    ...(Array.isArray(stored) ? stored : []),
    ...(profileEmail ? [profileEmail] : []),
  ]);
}

export function rememberEmail(email: string): string[] {
  const next = dedupeEmails([email, ...readSavedEmails()]);
  writeJson(SAVED_EMAILS_KEY, next);
  return next;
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
