import { useEffect, useState, type FormEvent } from "react";
import { weekly, type NotificationStatus } from "@/utilities/weekly";
import { PROFILE_KEY, readJson, type Profile } from "@/utilities/rsvpStorage";
import { fetchAuthState, type PublicUser } from "@/utilities/authClient";

const action =
  "w-full bg-purple-700 hover:bg-purple-600 text-white font-pixel text-sm py-3 px-3 disabled:opacity-60 focus-visible:outline-yellow";
const secondary =
  "text-yellow text-sm underline underline-offset-4 focus-visible:outline-yellow";
const prompts = {
  request: "Notification settings",
  loading: "Notification settings",
  inbox: "Check your inbox",
  preferences: "Notification settings",
  stop: "Stop weekly alerts?",
  saved: "Settings saved",
  stopped: "Weekly alerts are off",
};

function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-start justify-between gap-4 pt-4 pb-3 cursor-pointer">
      <span>
        <strong className="block leading-5">{label}</strong>
        <span className="block text-zinc-300 text-sm mt-1">{hint}</span>
      </span>
      <span className="shrink-0">
        <input
          type="checkbox"
          role="switch"
          aria-label={label}
          className="peer sr-only"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span
          aria-hidden="true"
          className="block w-11 h-6 p-1 bg-zinc-600 peer-checked:bg-yellow peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-yellow after:block after:w-4 after:h-4 after:bg-white peer-checked:after:translate-x-5 peer-checked:after:bg-black"
        />
      </span>
    </label>
  );
}

function Choice({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-3 py-1.5 text-sm cursor-pointer">
      <input
        type="checkbox"
        className="size-4 shrink-0 mt-0.5 accent-yellow"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}

export default function NotificationSettings() {
  const [view, setView] = useState<keyof typeof prompts>("loading");
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [prefs, setPrefs] = useState<NotificationStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [savedNotice, setSavedNotice] = useState("");
  const [authConfigured, setAuthConfigured] = useState(false);
  const [authUser, setAuthUser] = useState<PublicUser | null>(null);
  const missingInterest =
    prefs?.active && !prefs.useHistory && !prefs.workshops && !prefs.shows;
  const expired = () => {
    setView("request");
    setToken("");
    setPrefs(null);
    setError("This link is invalid or has expired. Request a fresh one below.");
    window.history.replaceState(null, "", window.location.pathname);
  };
  useEffect(() => {
    setEmail(readJson<Profile>(PROFILE_KEY)?.email ?? "");
    let stale = false;

    const loadAuth = () =>
      fetchAuthState().then(async (state) => {
        if (stale) return;
        setAuthConfigured(state.configured);
        setAuthUser(state.user);
        if (state.user?.emailVerified) {
          setView("loading");
          try {
            const res = await fetch("/api/me/notifications", {
              credentials: "same-origin",
            });
            if (!res.ok) throw Error("unavailable");
            const status = (await res.json()) as NotificationStatus;
            if (stale) return;
            setPrefs({
              ...status,
              series: Array.isArray(status.series) ? status.series : [],
            });
            setView("preferences");
          } catch {
            if (!stale) {
              setError("Couldn’t load your notification settings. Please refresh.");
              setView("request");
            }
          }
        } else {
          setView("request");
        }
      });

    const fragment = window.location.hash;
    if (fragment) {
      const match = /^#(settings|stop)\/([a-f0-9]{64})$/.exec(fragment);
      if (!match?.[2]) {
        expired();
        return;
      }
      const key = match[2];
      setToken(key);
      if (match[1] === "stop") {
        setView("stop");
        return;
      }
      setView("loading");
      weekly({ action: "status", token: key })
        .then((status) => {
          if (stale) return;
          if (!Array.isArray(status.series)) throw Error("unavailable");
          setPrefs(status);
          setView("preferences");
        })
        .catch(() => {
          if (!stale) expired();
        });
    } else {
      void loadAuth();
    }

    const onAuthChanged = () => {
      setAuthUser(null);
      setPrefs(null);
      setSavedNotice("");
      setView("request");
    };
    window.addEventListener("ph:auth-changed", onAuthChanged);

    return () => {
      stale = true;
      window.removeEventListener("ph:auth-changed", onAuthChanged);
    };
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setSavedNotice("");
    setBusy(true);
    try {
      if (view === "request") {
        await weekly({ action: "request", email });
        setView("inbox");
      } else if (view === "stop") {
        await weekly({ action: "stop", token });
        setView("stopped");
      } else if (view === "preferences" && prefs) {
        const { series, ...options } = prefs;
        const mutedSeries = series.filter((s) => s.muted).map((s) => s.id);
        if (authUser && !token) {
          const res = await fetch("/api/me/notifications", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({ ...options, mutedSeries }),
          });
          if (!res.ok) throw Error(res.status === 400 ? "invalid" : "unavailable");
          setSavedNotice("Settings saved.");
          return;
        }
        await weekly({
          action: "settings",
          token,
          ...options,
          mutedSeries,
        });
        setView("saved");
      }
      window.history.replaceState(null, "", window.location.pathname);
      setToken("");
      setPrefs(null);
    } catch (err) {
      if (
        err instanceof Error &&
        err.message === "invalid" &&
        view !== "request" &&
        !(authUser && !token)
      )
        expired();
      else
        setError(
          view === "request"
            ? "We couldn’t send the link. Check the address and try again in a few minutes."
            : "We couldn’t save that change. Please try again.",
        );
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1 className="font-pixel text-2xl sm:text-3xl leading-tight mb-4 text-balance">
        {prompts[view]}
      </h1>
      {view === "request" && (
        <form onSubmit={submit}>
          <p className="text-zinc-200 leading-relaxed mb-6">
            Choose which RSVP confirmations, reminders and organizer updates you
            receive. You can also get weekly recommendations based on your past
            RSVPs.
          </p>
          <label htmlFor="settings-email" className="block text-sm mb-2">
            Email used for RSVPs
          </label>
          <input
            id="settings-email"
            className="block border border-zinc-500 bg-zinc-900 px-3 py-3 w-full mb-3 focus-visible:outline-yellow"
            type="email"
            autoComplete="email"
            required
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
          />
          <button className={action} disabled={busy}>
            {busy ? "Sending…" : "Email me a private link"}
          </button>
          <p className="mt-4 text-sm text-zinc-400">
            The link expires in 24 hours. Requesting it won’t change any
            settings.
          </p>
          {authConfigured && !authUser && (
            <p className="mt-4 text-sm text-zinc-300">
              Have a Purdue Hackers ID?{" "}
              <a
                href="/api/auth/login?next=/notifications"
                className={secondary}
              >
                Sign in to manage directly
              </a>
            </p>
          )}
          {authUser?.emailVerified && prefs && (
            <p className="mt-4">
              <button
                type="button"
                className={secondary}
                onClick={() => {
                  setError("");
                  setSavedNotice("");
                  setView("preferences");
                }}
              >
                Back to settings for {authUser.email}
              </button>
            </p>
          )}
        </form>
      )}
      {view === "loading" && <p role="status">Loading your settings…</p>}
      {view === "inbox" && (
        <div role="status">
          <p className="mb-5 [overflow-wrap:anywhere]">
            We sent a private link to <strong>{email.trim()}</strong>. Open it
            within 24 hours to choose your emails.
          </p>
          <button className={secondary} onClick={() => setView("request")}>
            Use another address
          </button>
        </div>
      )}
      {view === "preferences" && prefs && (
        <form onSubmit={submit}>
          <p className="text-sm text-zinc-300 mb-4 [overflow-wrap:anywhere]">
            {authUser && !token
              ? `Managing email settings for ${authUser.email}.`
              : "Changing email settings keeps your RSVPs and recurring signups intact."}
          </p>
          <fieldset
            disabled={busy}
            className="border-y border-zinc-700 divide-y divide-zinc-700"
          >
            <legend className="sr-only">Event emails</legend>
            <div>
              <Toggle
                label="Weekly recommendations"
                hint="One email on Mondays, only when an event matches."
                checked={prefs.active}
                onChange={(active) => setPrefs({ ...prefs, active })}
              />
              {prefs.active && (
                <fieldset className="border-l-2 border-purple-500 pl-4 mb-4">
                  <legend className="sr-only">Match events using</legend>
                  <Choice
                    label="Topics and categories from my past RSVPs"
                    checked={prefs.useHistory}
                    onChange={(useHistory) =>
                      setPrefs({ ...prefs, useHistory })
                    }
                  />
                  <Choice
                    label="All workshops"
                    checked={prefs.workshops}
                    onChange={(workshops) => setPrefs({ ...prefs, workshops })}
                  />
                  <Choice
                    label="All shows"
                    checked={prefs.shows}
                    onChange={(shows) => setPrefs({ ...prefs, shows })}
                  />
                  {missingInterest && (
                    <p className="text-yellow text-sm" role="alert">
                      Choose at least one interest or turn off weekly
                      recommendations.
                    </p>
                  )}
                </fieldset>
              )}
            </div>
            <div>
              <Toggle
                label="Event reminders"
                hint="A heads-up before events you’ve signed up for."
                checked={prefs.reminders}
                onChange={(reminders) => setPrefs({ ...prefs, reminders })}
              />
              {prefs.reminders && prefs.series.length > 0 && (
                <fieldset className="border-l-2 border-purple-500 pl-4 mb-4">
                  <legend className="sr-only">Recurring reminders</legend>
                  {prefs.series.map((s) => (
                    <Choice
                      key={s.id}
                      label={s.name + " reminders"}
                      checked={!s.muted}
                      onChange={(enabled) =>
                        setPrefs({
                          ...prefs,
                          series: prefs.series.map((item) =>
                            item.id === s.id
                              ? { ...item, muted: !enabled }
                              : item,
                          ),
                        })
                      }
                    />
                  ))}
                </fieldset>
              )}
            </div>
            <Toggle
              label="Organizer updates"
              hint="Messages from the organizers of events you’ve signed up for."
              checked={prefs.updates}
              onChange={(updates) => setPrefs({ ...prefs, updates })}
            />
            <Toggle
              label="RSVP confirmations"
              hint="A receipt and calendar invite when you sign up for an event."
              checked={prefs.confirmations}
              onChange={(confirmations) =>
                setPrefs({ ...prefs, confirmations })
              }
            />
          </fieldset>
          <div className="flex justify-end mt-3 mb-5">
            <button
              type="button"
              disabled={busy}
              className={secondary}
              onClick={() =>
                setPrefs({
                  ...prefs,
                  active: false,
                  reminders: false,
                  confirmations: false,
                  updates: false,
                })
              }
            >
              Turn all off
            </button>
          </div>
          <button className={action} disabled={busy || missingInterest}>
            {busy ? "Saving…" : "Save settings"}
          </button>
          {savedNotice && (
            <p className="text-yellow mt-4 text-sm" role="status">
              {savedNotice}
            </p>
          )}
          {authUser && !token && (
            <p className="mt-4">
              <button
                type="button"
                className={secondary}
                onClick={() => {
                  setError("");
                  setSavedNotice("");
                  setView("request");
                }}
              >
                Manage a different email
              </button>
            </p>
          )}
        </form>
      )}
      {view === "stop" && (
        <form onSubmit={submit}>
          <p className="mb-6">
            Your other email settings and RSVPs will stay the same.
          </p>
          <button className={action} disabled={busy}>
            {busy ? "Saving…" : "Stop weekly alerts"}
          </button>
        </form>
      )}
      {(view === "saved" || view === "stopped") && (
        <div role="status">
          <p className="mb-5">
            Your RSVPs and recurring signups haven’t changed.
          </p>
          <div className="flex flex-wrap gap-5">
            <a className={secondary} href="/">
              Browse events
            </a>
            <button
              type="button"
              className={secondary}
              onClick={() => setView("request")}
            >
              Manage email settings
            </button>
          </div>
        </div>
      )}
      {error && (
        <p className="text-yellow mt-4 text-sm" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
