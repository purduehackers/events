import { useEffect, useState } from "react";
import type { EventSeries } from "@/types";
import { requestSeries, cancelDate } from "@/utilities/series";
import {
  PROFILE_KEY,
  readJson,
  writeJson,
  readSavedEmails,
  rememberEmail,
  readStoredRsvp,
  writeStoredRsvp,
  seriesKey,
  type Profile,
  type StoredRsvp,
} from "@/utilities/rsvpStorage";
import { weekly } from "@/utilities/weekly";
import { fetchAuthState, type PublicUser } from "@/utilities/authClient";
import Dialog from "./Dialog";
import { StarIcon2 } from "./icons/Icons";

interface RsvpProps {
  eventId: string;
  eventName: string;
  series?: EventSeries | null;
  start: string;
  gcalUrl: string;
  outlookUrl: string;
  icsUrl: string;
  icsName: string;
  walletUrl?: string | undefined;
  googleWalletUrl?: string | undefined;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Lets the Attendees facepile track this island's optimistic count changes
function announceCountChange(delta: number) {
  window.dispatchEvent(
    new CustomEvent("ph:rsvps-changed", { detail: { delta } }),
  );
}

function startsInLabel(startIso: string): string | null {
  const ms = new Date(startIso).getTime() - Date.now();
  if (Number.isNaN(ms)) return null;
  if (ms <= 0) return "happening now";
  const totalMinutes = Math.floor(ms / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `starts in ${days}d ${hours}h`;
  if (hours > 0) return `starts in ${hours}h ${minutes}m`;
  return `starts in ${minutes}m`;
}

const GHOST_BUTTON =
  "inline-flex items-center gap-1.5 font-pixel uppercase text-sm border-1 border-white/30 hover:border-white px-3 py-2 transition-[border-color,transform] duration-150 ease-snappy active:scale-[0.97] focus-visible:outline-yellow";

const CAL_OPTION =
  "w-full inline-flex items-center justify-center gap-2 font-pixel uppercase text-sm text-white border-1 border-zinc-700 hover:border-zinc-400 py-2.5 px-4 transition-[border-color,transform] duration-150 ease-snappy active:scale-[0.97] focus-visible:outline-yellow";

export default function Rsvp({
  eventId,
  eventName,
  series,
  start,
  gcalUrl,
  outlookUrl,
  icsUrl,
  icsName,
  walletUrl,
  googleWalletUrl,
}: RsvpProps) {
  const [alerts, setAlerts] = useState(false);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [savedEmails, setSavedEmails] = useState<string[]>([]);
  const [going, setGoing] = useState<StoredRsvp | null>(null);
  const [seriesToken, setSeriesToken] = useState("");
  const [checking, setChecking] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [authConfigured, setAuthConfigured] = useState(false);
  const [authUser, setAuthUser] = useState<PublicUser | null>(null);
  const [serverRsvpId, setServerRsvpId] = useState<number | null>(null);
  const [serverCanCancel, setServerCanCancel] = useState(false);
  const [loginNext, setLoginNext] = useState("/my-events");
  // Branch swaps animate only when the user caused them. The hydration swap
  // (SSR form → remembered state) happens on every visit and stays instant.
  const [animateSwap, setAnimateSwap] = useState(false);

  useEffect(() => {
    setLoginNext(window.location.pathname + window.location.search);
    let stale = false;

    const savedProfile = readJson<Profile>(PROFILE_KEY);
    setSavedEmails(readSavedEmails());
    if (savedProfile?.email) {
      setProfile(savedProfile);
      setEmail(savedProfile.email);
      setName(savedProfile.name ?? "");
    }
    const saved = readStoredRsvp(eventId);
    const current = saved?.email && saved.email !== savedProfile?.email ? null : saved;
    setGoing(current);

    void fetchAuthState().then(async (state) => {
      if (stale) return;
      setAuthConfigured(state.configured);
      setAuthUser(state.user);
      if (state.user) {
        const isIdEmail =
          savedProfile?.email?.toLowerCase() === state.user.email.toLowerCase();
        const resolvedProfile: Profile =
          savedProfile?.email && !isIdEmail
            ? {
                email: savedProfile.email,
                name: savedProfile.name || state.user.name,
              }
            : {
                email: isIdEmail ? state.user.email : savedProfile?.email || state.user.email,
                name: state.user.name || savedProfile?.name || "",
              };
        setProfile(resolvedProfile);
        setEmail(resolvedProfile.email);
        setName(resolvedProfile.name ?? "");
        if (state.user.emailVerified) {
          try {
            const res = await fetch(`/api/me/rsvps?event=${encodeURIComponent(eventId)}`, {
              credentials: "same-origin",
            });
            if (!stale && res.ok) {
              const data = (await res.json()) as {
                upcoming?: { rsvpId: number; canCancel: boolean; createdAt: string }[];
                past?: { rsvpId: number; canCancel: boolean; createdAt: string }[];
              };
              const match = data.upcoming?.[0] ?? data.past?.[0];
              if (match) {
                setServerRsvpId(match.rsvpId);
                setServerCanCancel(match.canCancel);
                setGoing((prev) =>
                  prev ?? {
                    at: match.createdAt,
                    email: state.user?.email,
                  },
                );
              }
            }
          } catch {
            // Fall back to local storage if server RSVP lookup fails
          }
        }
      }
    });

    const onAuthChanged = () => {
      setAuthUser(null);
      setServerRsvpId(null);
      setServerCanCancel(false);
      const localProfile = readJson<Profile>(PROFILE_KEY);
      setProfile(localProfile?.email ? localProfile : null);
      setEmail(localProfile?.email ?? "");
      setName(localProfile?.name ?? "");
    };
    window.addEventListener("ph:auth-changed", onAuthChanged);

    if (!series || !savedProfile?.email) {
      return () => {
        stale = true;
        window.removeEventListener("ph:auth-changed", onAuthChanged);
      };
    }
    const key = seriesKey(series.id, savedProfile.email);
    const token = readJson<string>(key);
    if (!token) {
      return () => {
        stale = true;
        window.removeEventListener("ph:auth-changed", onAuthChanged);
      };
    }

    // Recheck the list on each visit. A date may have been published, skipped
    // from another device, or withdrawn since the original signup.
    setChecking(true);
    requestSeries(token, "status")
      .then((result) => {
        if (stale) return;
        if (!result.active || result.seriesId !== series.id) {
          writeJson(key, null);
          setSeriesToken("");
          return;
        }
        setSeriesToken(token);
        const date = result.dates.find((item) => String(item.id) === eventId);
        if (date) {
          setGoing({ at: new Date().toISOString(), cancelToken: date.cancelToken });
        } else if (current?.joinedSeries) {
          setGoing(null);
          writeStoredRsvp(eventId, null);
        }
      })
      .catch(() => {
        if (!stale) setMessage("Couldn't check recurring RSVPs. Refresh to try again.");
      })
      .finally(() => { if (!stale) setChecking(false); });
    return () => {
      stale = true;
      window.removeEventListener("ph:auth-changed", onAuthChanged);
    };
  }, [eventId, series]);

  const submitRsvp = async (submitEmail: string, submitName: string) => {
    if (!EMAIL_PATTERN.test(submitEmail.trim())) {
      setMessage("Please input a valid email.");
      return;
    }

    setIsBusy(true);
    setMessage("");

    try {
      const response = await fetch("/api/rsvps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: submitEmail.trim(),
          name: submitName.trim() || undefined,
          event: eventId,
          series: series?.id,
        }),
      });

      const data = await response.json();
      // A duplicate confirms the RSVP without disclosing any existing tokens.
      if (!response.ok && !/already on the list/i.test(data.error ?? "")) {
        setMessage(data.error || "An error occurred. Please try again.");
        return;
      }

      const savedProfile: Profile = { email: submitEmail.trim(), name: submitName.trim() };
      const record: StoredRsvp = {
        at: new Date().toISOString(),
        email: savedProfile.email,
        cancelToken: data.doc?.cancelToken,
        joinedSeries: Boolean(data.doc?.seriesToken),
      };
      if (series) {
        const key = seriesKey(series.id, savedProfile.email);
        if (data.doc?.seriesToken) writeJson(key, data.doc.seriesToken);
        setSeriesToken(data.doc?.seriesToken || readJson<string>(key) || "");
      }
      writeJson(PROFILE_KEY, savedProfile);
      setSavedEmails(rememberEmail(savedProfile.email));
      writeStoredRsvp(eventId, record);
      setProfile(savedProfile);
      setGoing(record);
      setShowForm(false);
      setMessage("");
      setAnimateSwap(true);
      if (response.ok) announceCountChange(1);
      if (alerts) {
        setAlerts(false);
        try {
          await weekly({ action: "request", email: savedProfile.email });
          setMessage("Check your inbox, then turn on weekly recommendations in Notification settings.");
        } catch {
          setMessage("Your RSVP is saved. We couldn’t send the link for weekly alerts. Try again from Notification settings on the events page.");
        }
      }
    } catch {
      setMessage("An error occurred. Please try again.");
    } finally {
      setIsBusy(false);
    }
  };

  const cancelRsvp = async () => {
    if (!going?.cancelToken && !(serverRsvpId && serverCanCancel)) return;
    setIsBusy(true);
    setMessage("");
    try {
      if (going?.cancelToken) {
        await cancelDate(going.cancelToken);
      } else if (serverRsvpId) {
        const res = await fetch("/api/me/rsvps/cancel", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ rsvpId: serverRsvpId }),
        });
        if (!res.ok) throw new Error("cancel failed");
      }
      writeStoredRsvp(eventId, null);
      setGoing(null);
      setServerRsvpId(null);
      setServerCanCancel(false);
      setMessage(seriesToken
        ? "You skipped this date. Your other RSVPs are unchanged."
        : "You're off the list. Change of plans again? RSVP below."
      );
      setAnimateSwap(true);
      announceCountChange(-1);
    } catch {
      setMessage("Couldn't cancel — try again in a minute.");
    } finally {
      setIsBusy(false);
    }
  };

  const inviteFriend = async () => {
    const url = window.location.origin + window.location.pathname;
    try {
      if (navigator.share) {
        await navigator.share({ title: eventName, url });
      } else {
        await navigator.clipboard.writeText(url);
        setMessage("Event link copied — send it to a friend!");
      }
    } catch {
      // share sheet dismissed
    }
  };

  const swapClass = animateSwap ? "fade-in-up" : "";
  const reveal = (step: number) =>
    animateSwap ? { animationDelay: `${step * 40}ms` } : undefined;

  const statusMessage = (align: string) =>
    message ? (
      <p key={message} role="status" className={`fade-in-up font-sans text-sm mt-3 ${align}`}>
        {message}
      </p>
    ) : null;

  const askHeading = (
    <div className="font-pixel flex items-center justify-center gap-4 text-white text-xl text-center mt-2 sm:mt-0 mb-4 sm:mb-6">
      <StarIcon2 className="w-4 h-4 animate-idle-icon text-purple-400" />
      <span className="text-balance">Want to come? RSVP below!</span>
      <StarIcon2 className="w-4 h-4 animate-idle-icon text-purple-400" />
    </div>
  );

  const manageLink = seriesToken && (
    <a
      className="inline-block underline underline-offset-4 hover:text-yellow focus-visible:outline-yellow"
      href={`/rsvp/series#${seriesToken}`}
    >
      Manage recurring RSVPs
    </a>
  );

  const seriesNote = series && (
    <div className="text-sm font-subtext leading-relaxed mb-4 border-l-2 border-yellow pl-3">
      {seriesToken && !showForm ? (
        <>Your {series.name} subscription is active. {manageLink}</>
      ) : (
        <>
          This RSVP includes all future dates in the <strong>{series.name}</strong> series.
          {" "}Skip a date or stop anytime.
        </>
      )}
    </div>
  );

  const weeklyChoice = (
    <label className="flex items-start gap-2.5 py-1 text-sm font-subtext leading-snug cursor-pointer">
      <input
        type="checkbox"
        className="mt-0.5 size-4 shrink-0 accent-yellow cursor-pointer"
        checked={alerts}
        onChange={(e) => setAlerts(e.target.checked)}
      />
      <span>Email me weekly when events match my past RSVPs. I’ll confirm by email.</span>
    </label>
  );

  let content;
  if (checking && !going) {
    content = <p role="status" className="font-subtext text-sm">Checking your RSVPs…</p>;
  } else if (going) {
    // After the yes, the panel's job flips from asking to anticipation:
    // countdown, next actions, and cancelling demoted to quiet prose.
    const countdown = startsInLabel(start);
    const walletHref = walletUrl
      ? walletUrl +
        (profile?.name ? `?guest=${encodeURIComponent(profile.name)}` : "")
      : undefined;
    const googleWalletHref = googleWalletUrl
      ? googleWalletUrl +
        (profile?.name ? `?guest=${encodeURIComponent(profile.name)}` : "")
      : undefined;
    content = (
      <div>
        <div
          className={`flex flex-wrap items-center justify-between gap-3 ${swapClass}`}
          style={reveal(0)}
        >
          <div className="font-pixel flex items-center gap-3 text-2xl">
            <StarIcon2 className="w-4 h-4 animate-idle-icon text-yellow" />
            <span>You&apos;re in</span>
          </div>
          {countdown && (
            <span className="font-pixel uppercase text-xs text-yellow border-1 border-yellow/40 px-2 py-1 whitespace-nowrap">
              ▸ {countdown}
            </span>
          )}
        </div>
        <p
          className={`mt-2 font-subtext text-sm text-white/70 [overflow-wrap:anywhere] ${swapClass}`}
          style={reveal(1)}
        >
          {profile?.email ? `RSVP'd as ${profile.email}` : "You're on the list"}
        </p>
        {series && seriesToken && (
          <p className="mt-3 font-subtext text-sm leading-relaxed">
            You're signed up for future dates in the {series.name} series.{" "}{manageLink}
          </p>
        )}
        {series && !seriesToken && !checking && !going.joinedSeries && going.cancelToken && (
          <p className="mt-3 font-subtext text-sm leading-relaxed">
            Check your confirmation email to manage your RSVPs.
          </p>
        )}
        <div className={`mt-5 flex flex-wrap gap-2 ${swapClass}`} style={reveal(2)}>
          <Dialog
            title="Add to Calendar"
            description="Choose a calendar for this date."
            trigger={
              <button type="button" className={GHOST_BUTTON}>
                + Add to Calendar
              </button>
            }
            children={
              <div className="flex flex-col gap-2">
                <a href={gcalUrl} target="_blank" rel="noreferrer" className={CAL_OPTION}>
                  Google Calendar
                </a>
                <a href={outlookUrl} target="_blank" rel="noreferrer" className={CAL_OPTION}>
                  Outlook.com
                </a>
                <a href={icsUrl} download={icsName} className={CAL_OPTION}>
                  iCal (Apple / Outlook)
                </a>
              </div>
            }
            closeNode={
              <button
                type="button"
                className="font-pixel uppercase text-xs text-zinc-400 hover:text-white transition-colors duration-150"
              >
                Done
              </button>
            }
          />
          {walletHref && (
            <a href={walletHref} className={GHOST_BUTTON}>
              ⌾ Apple Wallet
            </a>
          )}
          {googleWalletHref && (
            <a
              href={googleWalletHref}
              target="_blank"
              rel="noopener noreferrer"
              className={GHOST_BUTTON}
            >
              ⌾ Google Wallet
            </a>
          )}
          <button type="button" onClick={inviteFriend} className={GHOST_BUTTON}>
            Invite a friend
          </button>
        </div>
        <p
          className={`mt-5 font-subtext text-sm text-white/60 ${swapClass}`}
          style={reveal(3)}
        >
          Can&apos;t make it anymore?{" "}
          {going.cancelToken || (serverRsvpId && serverCanCancel) ? (
            <>
              <button
                type="button"
                onClick={cancelRsvp}
                disabled={isBusy || checking}
                className="cursor-pointer underline underline-offset-4 hover:text-white transition-colors duration-150 disabled:opacity-60 focus-visible:outline-yellow"
              >
                {isBusy ? "Cancelling..." : seriesToken ? "Skip this date" : "Cancel your RSVP"}
              </button>
              .
            </>
          ) : (
            <>Use the link in your confirmation email.</>
          )}
        </p>
        {statusMessage("text-left")}
      </div>
    );
  } else if (profile && !showForm) {
    // Returning guest (or signed-in Purdue Hackers ID), not yet going: one click does it
    const emailOptions: { email: string; label: string }[] = [];
    if (authUser) {
      const seen = new Set<string>();
      const addOption = (addr: string, label: string) => {
        const lower = addr.toLowerCase();
        if (seen.has(lower)) return;
        seen.add(lower);
        emailOptions.push({ email: addr, label });
      };
      addOption(authUser.email, `${authUser.email} (Purdue Hackers ID)`);
      for (const addr of savedEmails) {
        addOption(addr, `${addr} (Saved on this device)`);
      }
      if (profile.email) {
        addOption(profile.email, `${profile.email} (Saved on this device)`);
      }
    }

    const selectedEmail =
      (authUser &&
        emailOptions.find(
          (o) => o.email.toLowerCase() === profile.email.toLowerCase(),
        )?.email) ??
      profile.email;

    content = (
      <div className={swapClass}>
        {askHeading}
        {seriesNote}
        <div className="flex flex-col gap-2">
          {authUser && (
            <div className="flex flex-col gap-1">
              <label
                htmlFor="rsvp-email-select"
                className="font-subtext text-xs uppercase tracking-widest text-white/80"
              >
                RSVP Email
              </label>
              <select
                id="rsvp-email-select"
                aria-label="Email for RSVP"
                value={selectedEmail}
                onChange={(e) => {
                  const next = e.target.value;
                  if (next === "__other__") {
                    setEmail("");
                    setAlerts(false);
                    setShowForm(true);
                    setAnimateSwap(true);
                    return;
                  }
                  const isIdEmail =
                    next.toLowerCase() === authUser.email.toLowerCase();
                  const localProfile = readJson<Profile>(PROFILE_KEY);
                  const nextName = isIdEmail
                    ? authUser.name
                    : localProfile?.email?.toLowerCase() === next.toLowerCase()
                      ? localProfile.name ?? ""
                      : "";
                  setProfile({ email: next, name: nextName });
                  setEmail(next);
                  setName(nextName);
                  setSeriesToken(
                    series ? readJson<string>(seriesKey(series.id, next)) || "" : "",
                  );
                }}
                disabled={isBusy || checking}
                className="w-full min-w-0 bg-zinc-900 dark:bg-black text-white border-1 border-zinc-700 dark:border-white p-2 font-subtext text-sm focus-visible:outline-yellow"
              >
                {emailOptions.map((opt) => (
                  <option key={opt.email} value={opt.email}>
                    {opt.label}
                  </option>
                ))}
                <option value="__other__">Use a different email…</option>
              </select>
            </div>
          )}
          {weeklyChoice}
          <button
            type="button"
            onClick={() => submitRsvp(profile.email, profile.name ?? "")}
            disabled={isBusy || checking}
            className="cursor-pointer w-full text-white bg-purple-700 dark:bg-black font-pixel font-bold py-2 px-4 [overflow-wrap:anywhere] disabled:opacity-85 focus-visible:outline-yellow"
          >
            {isBusy ? "Submitting..." : `RSVP as ${profile.email}`}
          </button>
          {!authUser && (
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-center">
              <button
                type="button"
                onClick={() => {
                  setAlerts(false);
                  setShowForm(true);
                  setAnimateSwap(true);
                }}
                className="cursor-pointer font-subtext text-xs text-white/70 hover:text-white transition-colors duration-150 focus-visible:outline-yellow"
              >
                not you? use a different email →
              </button>
              {authConfigured && (
                <a
                  href={`/api/auth/login?next=${encodeURIComponent(loginNext)}`}
                  className="font-subtext text-xs text-yellow underline underline-offset-4 hover:text-white transition-colors duration-150 focus-visible:outline-yellow"
                >
                  Sign in with Purdue Hackers ID
                </a>
              )}
            </div>
          )}
        </div>
        {statusMessage("text-center")}
      </div>
    );
  } else {
    content = (
      <div className={swapClass}>
        {askHeading}
        {seriesNote}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitRsvp(email, name);
          }}
          className="w-full max-w-full flex flex-col gap-3"
        >
          <div className="w-full max-w-full flex flex-col gap-2 md:flex-row md:gap-4">
            <div className="w-full min-w-0 flex flex-col gap-1 md:flex-1">
              <label htmlFor="rsvp-email" className="font-subtext text-sm uppercase tracking-widest">
                Email *
              </label>
              <input
                id="rsvp-email"
                type="email"
                autoComplete="email"
                placeholder="wack@hacker.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="w-full min-w-0 bg-zinc-900 dark:bg-transparent text-white border-1 border-zinc-700 dark:border-white dark:border-2 p-2 focus-visible:outline-yellow"
              />
            </div>
            <div className="w-full min-w-0 flex flex-col gap-1 md:flex-1">
              <label htmlFor="rsvp-name" className="font-subtext text-sm uppercase tracking-widest">
                Name / Title
              </label>
              <input
                id="rsvp-name"
                autoComplete="name"
                type="text"
                placeholder="Lord Wamuu"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full min-w-0 bg-zinc-900 dark:bg-transparent text-white border-1 border-zinc-700 dark:border-white dark:border-2 p-2 focus-visible:outline-yellow"
              />
            </div>
          </div>
          {weeklyChoice}
          <button
            type="submit"
            disabled={isBusy || checking}
            className="cursor-pointer text-white bg-purple-700 dark:bg-black font-pixel font-bold mt-2 py-2 px-4 disabled:opacity-85 focus-visible:outline-yellow"
          >
            {isBusy ? "Submitting..." : "RSVP"}
          </button>
          {authConfigured && !authUser && (
            <a
              href={`/api/auth/login?next=${encodeURIComponent(loginNext)}`}
              className="w-full text-center font-pixel uppercase text-sm text-white border-1 border-white/40 hover:border-white py-2 px-4 transition-colors duration-150 focus-visible:outline-yellow"
            >
              Sign in with Purdue Hackers ID
            </a>
          )}
          {statusMessage("text-center")}
        </form>
      </div>
    );
  }

  return (
    <div className="w-full bg-black dark:bg-purple-700 text-white border-1 border-white dark:border-black p-6 sm:p-10 sm:px-12">
      {content}
    </div>
  );
}
