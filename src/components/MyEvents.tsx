import { useEffect, useState } from "react";
import { TZDate } from "@date-fns/tz";
import { format } from "date-fns";
import type { UserRsvpItem } from "@/pages/api/me/rsvps";
import { fetchAuthState, signOut, type PublicUser } from "@/utilities/authClient";
import { getCategorySlug } from "@/utilities/helpers";
import { forgetCancelledDate } from "@/utilities/rsvpStorage";

interface MyEventsProps {
  walletConfigured: boolean;
}

const EVENT_TZ = "America/Indiana/Indianapolis";

function formatEventWhen(startIso: string): string {
  const d = new TZDate(startIso, EVENT_TZ);
  return `${format(d, "EEE, MMM d, yyyy")} • ${format(d, "h:mm a")} ET`;
}

const ACTION_BTN =
  "inline-flex items-center gap-1.5 font-pixel uppercase text-xs border-1 border-white/30 hover:border-white px-2.5 py-1.5 transition-[border-color,transform] duration-150 ease-snappy active:scale-[0.97] focus-visible:outline-yellow";

export default function MyEvents({ walletConfigured }: MyEventsProps) {
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [upcoming, setUpcoming] = useState<UserRsvpItem[]>([]);
  const [past, setPast] = useState<UserRsvpItem[]>([]);
  const [error, setError] = useState("");
  const [cancellingId, setCancellingId] = useState<number | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<number | null>(null);

  const loadRsvps = async () => {
    setError("");
    try {
      const res = await fetch("/api/me/rsvps", { credentials: "same-origin" });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(data?.error || "Couldn't load your RSVPs. Please refresh.");
        return;
      }
      const data = (await res.json()) as {
        upcoming: UserRsvpItem[];
        past: UserRsvpItem[];
      };
      setUpcoming(data.upcoming);
      setPast(data.past);
    } catch {
      setError("Couldn't load your RSVPs. Please refresh.");
    }
  };

  useEffect(() => {
    let cancelled = false;
    fetchAuthState(true)
      .then(async (state) => {
        if (cancelled) return;
        setConfigured(state.configured);
        setUser(state.user);
        if (state.user && state.user.emailVerified) {
          await loadRsvps();
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleCancel = async (item: UserRsvpItem) => {
    setCancellingId(item.rsvpId);
    setError("");
    try {
      const res = await fetch("/api/me/rsvps/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ rsvpId: item.rsvpId }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(data?.error || "Couldn't cancel that RSVP. Please try again.");
        return;
      }
      setConfirmCancelId(null);
      setUpcoming((prev) => prev.filter((r) => r.rsvpId !== item.rsvpId));
      // Clear any matching stored local RSVP if present
      forgetCancelledDate(String(item.rsvpId));
    } catch {
      setError("Couldn't cancel that RSVP. Please try again.");
    } finally {
      setCancellingId(null);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    setUser(null);
    setUpcoming([]);
    setPast([]);
  };

  if (loading) {
    return (
      <div className="py-8 text-center">
        <p role="status" className="font-pixel text-sm text-white/70">
          Loading your events…
        </p>
      </div>
    );
  }

  if (!configured) {
    return (
      <div className="py-4">
        <h1 className="font-pixel text-2xl text-white">My Events</h1>
        <p className="mt-3 text-sm text-white/70">
          Purdue Hackers ID sign-in is not configured on this environment yet.
        </p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="py-4">
        <h1 className="font-pixel text-2xl sm:text-3xl text-white">My Events</h1>
        <p className="mt-3 text-sm sm:text-base text-white/80 leading-relaxed">
          Sign in with your Purdue Hackers ID to auto-fill RSVPs, manage your upcoming
          dates from any device, and see past events you&apos;ve gone to.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <a
            href="/api/auth/login?next=/my-events"
            className="inline-flex items-center justify-center bg-yellow text-black font-pixel uppercase text-sm font-bold px-5 py-3 border-2 border-black hover:bg-white transition-colors duration-150 focus-visible:outline-yellow"
          >
            Sign in with Purdue Hackers ID
          </a>
          <a
            href="/"
            className="inline-flex items-center justify-center font-pixel uppercase text-sm text-white border-1 border-white/40 hover:border-white px-4 py-3 transition-colors duration-150"
          >
            Browse events
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      {/* Account header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b-1 border-white/20 pb-5">
        <div className="flex items-center gap-3 min-w-0">
          {user.picture && (
            <img
              src={user.picture}
              alt={user.name}
              className="w-11 h-11 object-cover border-2 border-yellow shrink-0"
            />
          )}
          <div className="min-w-0">
            <h1 className="font-pixel text-xl sm:text-2xl text-white truncate">
              {user.name}
            </h1>
            <p className="text-xs sm:text-sm text-white/70 [overflow-wrap:anywhere]">
              {user.email}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href="/notifications" className={ACTION_BTN}>
            Notifications
          </a>
          <button
            type="button"
            onClick={handleSignOut}
            className={`${ACTION_BTN} cursor-pointer text-white/80 hover:text-white`}
          >
            Sign out
          </button>
        </div>
      </div>

      {!user.emailVerified ? (
        <p role="alert" className="text-sm text-yellow border-1 border-yellow/50 p-4">
          Your Purdue Hackers ID email ({user.email}) isn&apos;t verified yet. Verify it
          at{" "}
          <a
            href="https://id.purduehackers.com"
            target="_blank"
            rel="noreferrer"
            className="underline"
          >
            id.purduehackers.com
          </a>{" "}
          to sync your RSVPs.
        </p>
      ) : (
        <>
          {/* Summary */}
          <div className="flex flex-wrap gap-3 text-xs font-pixel uppercase">
            <span className="border-1 border-yellow/60 text-yellow px-2.5 py-1">
              {upcoming.length} upcoming
            </span>
            <span className="border-1 border-white/30 text-white/80 px-2.5 py-1">
              {past.length} past attended
            </span>
          </div>

          {error && (
            <p role="alert" className="text-sm text-red-400 border-1 border-red-400/50 p-3">
              {error}
            </p>
          )}

          {/* Upcoming RSVPs */}
          <section>
            <h2 className="font-pixel text-sm uppercase text-yellow mb-3">
              -- Upcoming RSVPs --
            </h2>
            {upcoming.length === 0 ? (
              <div className="border-1 border-white/20 p-5 text-sm text-white/75">
                <p>No upcoming RSVPs yet.</p>
                <a
                  href="/"
                  className="inline-block mt-2 font-pixel uppercase text-xs text-yellow underline underline-offset-4"
                >
                  Explore upcoming events →
                </a>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {upcoming.map((item) => {
                  const categorySlug = getCategorySlug(item.event.eventType);
                  const eventHref = `/events/${categorySlug}/${item.event.slug}`;
                  const isConfirming = confirmCancelId === item.rsvpId;
                  const isCancelling = cancellingId === item.rsvpId;

                  return (
                    <article
                      key={item.rsvpId}
                      className="border-1 border-white/25 bg-black/50 p-4 flex flex-col gap-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-pixel text-xs uppercase text-yellow">
                            {formatEventWhen(item.event.start)}
                          </p>
                          <h3 className="font-pixel text-lg text-white mt-1">
                            <a
                              href={eventHref}
                              className="hover:text-yellow underline-offset-4 hover:underline"
                            >
                              {item.event.name}
                            </a>
                          </h3>
                          {item.event.location_name && (
                            <p className="text-xs text-white/70 mt-0.5">
                              {item.event.location_name}
                            </p>
                          )}
                        </div>
                        <span className="font-pixel uppercase text-[11px] border-1 border-white/30 px-2 py-0.5 text-white/80">
                          {categorySlug}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <a href={eventHref} className={ACTION_BTN}>
                          Event page
                        </a>
                        <a
                          href={`/api/events.ics?slug=${encodeURIComponent(item.event.slug)}`}
                          download={`${item.event.slug}.ics`}
                          className={ACTION_BTN}
                        >
                          + Calendar
                        </a>
                        {walletConfigured && (
                          <a
                            href={`/api/wallet/${encodeURIComponent(item.event.slug)}?guest=${encodeURIComponent(user.name)}`}
                            className={ACTION_BTN}
                          >
                            ⌾ Apple Wallet
                          </a>
                        )}
                        {item.canCancel && (
                          isConfirming ? (
                            <div className="flex items-center gap-2 ml-auto">
                              <button
                                type="button"
                                disabled={isCancelling}
                                onClick={() => void handleCancel(item)}
                                className="cursor-pointer font-pixel uppercase text-xs bg-red-600 text-white px-2.5 py-1.5 border-1 border-red-400 disabled:opacity-60"
                              >
                                {isCancelling ? "Cancelling..." : "Confirm cancel"}
                              </button>
                              <button
                                type="button"
                                disabled={isCancelling}
                                onClick={() => setConfirmCancelId(null)}
                                className="cursor-pointer font-pixel uppercase text-xs text-white/70 hover:text-white px-2 py-1.5"
                              >
                                Keep
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmCancelId(item.rsvpId)}
                              className="cursor-pointer ml-auto font-pixel uppercase text-xs text-white/65 hover:text-red-400 underline underline-offset-4 transition-colors duration-150"
                            >
                              Cancel RSVP
                            </button>
                          )
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Past Events */}
          <section>
            <h2 className="font-pixel text-sm uppercase text-white/80 mb-3">
              -- Past Events --
            </h2>
            {past.length === 0 ? (
              <p className="text-sm text-white/60 border-1 border-white/15 p-4">
                No past RSVPs recorded under {user.email} yet.
              </p>
            ) : (
              <div className="flex flex-col divide-y divide-white/15 border-1 border-white/20">
                {past.map((item) => {
                  const categorySlug = getCategorySlug(item.event.eventType);
                  const eventHref = `/events/${categorySlug}/${item.event.slug}`;
                  return (
                    <a
                      key={item.rsvpId}
                      href={eventHref}
                      className="p-3.5 flex flex-wrap items-center justify-between gap-2 hover:bg-white/5 transition-colors duration-150"
                    >
                      <div className="min-w-0">
                        <p className="font-pixel text-xs text-white/60 uppercase">
                          {formatEventWhen(item.event.start)}
                        </p>
                        <p className="font-pixel text-base text-white mt-0.5 truncate">
                          {item.event.name}
                        </p>
                        {item.event.location_name && (
                          <p className="text-xs text-white/60">
                            {item.event.location_name}
                          </p>
                        )}
                      </div>
                      <span className="font-pixel uppercase text-[11px] border-1 border-white/25 px-2 py-0.5 text-white/75 shrink-0">
                        {categorySlug} ↗
                      </span>
                    </a>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
