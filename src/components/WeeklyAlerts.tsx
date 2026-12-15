import { useEffect, useState, type FormEvent } from "react";
import { weekly, type AlertOptions } from "@/utilities/weekly";
import { PROFILE_KEY, readJson, type Profile } from "@/utilities/rsvpStorage";

type View =
  | "request"
  | "loading"
  | "inbox"
  | "preferences"
  | "stop"
  | "saved"
  | "stopped";
const action =
  "w-full bg-purple-700 hover:bg-purple-600 text-white font-pixel text-sm py-3 px-3 disabled:opacity-60 focus-visible:outline-yellow";
const secondary =
  "text-yellow text-sm underline underline-offset-4 focus-visible:outline-yellow";
const prompts: Record<View, string> = {
  request: "Weekly alerts",
  loading: "Weekly alerts",
  inbox: "Check your inbox",
  preferences: "Pick your interests",
  stop: "Stop weekly alerts?",
  saved: "Alerts are on",
  stopped: "Alerts are off",
};
const options: [keyof AlertOptions, string, string][] = [
  [
    "useHistory",
    "Based on my RSVPs",
    "Match categories and topics from events I signed up for.",
  ],
  ["workshops", "All workshops", "Include every upcoming workshop."],
  ["shows", "All shows", "Include every upcoming show."],
];

export default function WeeklyAlerts() {
  const [view, setView] = useState<View>("request");
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [active, setActive] = useState(false);
  const [prefs, setPrefs] = useState<AlertOptions>({
    useHistory: true,
    workshops: false,
    shows: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setEmail(readJson<Profile>(PROFILE_KEY)?.email ?? "");
    const fragment = window.location.hash;
    if (!fragment) return;
    const match = /^#(settings|stop)\/([a-f0-9]{64})$/.exec(fragment);
    if (!match?.[2]) {
      setError("This link is incomplete. Request a new one below.");
      return;
    }
    const mode = match[1];
    const key = match[2];
    setToken(key);
    if (mode === "stop") {
      setView("stop");
      return;
    }
    setView("loading");
    let stale = false;
    weekly({ action: "status", token: key })
      .then((status) => {
        if (stale) return;
        setActive(!!status.active);
        setPrefs({
          useHistory: status.useHistory,
          workshops: status.workshops,
          shows: status.shows,
        });
        setView("preferences");
      })
      .catch(() => {
        if (stale) return;
        setView("request");
        setError(
          "We couldn’t open that link. Request a fresh one with your email.",
        );
      });
    return () => {
      stale = true;
    };
  }, []);

  async function submit(
    e: FormEvent,
    intent: "request" | "save" | "stop" | "disable",
  ) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (intent === "request") {
        await weekly({ action: "request", email });
        setView("inbox");
      } else if (intent === "save") {
        await weekly({ action: "save", token, ...prefs });
        setView("saved");
      } else {
        await weekly({ action: intent, token });
        setView("stopped");
      }
      window.history.replaceState(null, "", window.location.pathname);
      setToken("");
    } catch (err) {
      if (
        err instanceof Error &&
        err.message === "invalid" &&
        intent !== "request"
      ) {
        setError(
          "That link has expired or was already used. Request a fresh one.",
        );
        setView("request");
      } else {
        setError(
          "We couldn’t save that change. Please try again in a few minutes.",
        );
      }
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
        <form onSubmit={(e) => submit(e, "request")}>
          <p className="text-zinc-200 leading-relaxed mb-6">
            Get one email on Mondays when the week ahead matches your past
            RSVPs. You can also follow workshops and shows.
          </p>
          <label htmlFor="weekly-email" className="block text-sm mb-2">
            Email used for RSVPs
          </label>
          <input
            id="weekly-email"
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
            {busy ? "Sending…" : "Email me a link"}
          </button>
          <p className="mt-4 text-sm text-zinc-400">
            Use the link to sign up or change your interests. Your RSVPs stay
            the same.
          </p>
        </form>
      )}
      {view === "loading" && <p role="status">Loading your preferences…</p>}
      {view === "inbox" && (
        <div role="status">
          <p className="mb-5 [overflow-wrap:anywhere]">
            Check <strong>{email.trim()}</strong> for a link to choose your
            interests. The link is valid for 24 hours.
          </p>
          <button className={secondary} onClick={() => setView("request")}>
            Use a different address
          </button>
        </div>
      )}
      {view === "preferences" && (
        <form onSubmit={(e) => submit(e, "save")}>
          <p className="mb-5 text-zinc-300">
            One email on Mondays, only when an event matches. We’ll skip dates
            you’ve already booked or canceled.
          </p>
          <fieldset className="mb-6 border-b border-zinc-700" disabled={busy}>
            <legend className="sr-only">Match events using</legend>
            {options.map(([key, title, hint]) => (
              <label
                key={key}
                className="flex gap-3 items-start py-4 border-t border-zinc-700 cursor-pointer"
              >
                <input
                  className="mt-1 size-4 shrink-0 accent-yellow"
                  type="checkbox"
                  checked={prefs[key]}
                  onChange={(e) =>
                    setPrefs({ ...prefs, [key]: e.target.checked })
                  }
                />
                <span>
                  <strong className="block">{title}</strong>
                  <span className="text-zinc-300 text-sm">{hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <button
            className={action}
            disabled={busy || !Object.values(prefs).some(Boolean)}
          >
            {busy
              ? "Saving…"
              : active
                ? "Save preferences"
                : "Turn on weekly alerts"}
          </button>
          {active && (
            <button
              type="button"
              className={secondary + " mt-5"}
              disabled={busy}
              onClick={() => setView("stop")}
            >
              Unsubscribe from weekly alerts
            </button>
          )}
        </form>
      )}
      {view === "stop" && (
        <form onSubmit={(e) => submit(e, active ? "disable" : "stop")}>
          <p className="mb-6">
            Your RSVPs and event reminders will stay active.
          </p>
          <button className={action} disabled={busy}>
            {busy ? "Saving…" : "Stop weekly alerts"}
          </button>
          {active && (
            <button
              type="button"
              className={secondary + " mt-5"}
              disabled={busy}
              onClick={() => setView("preferences")}
            >
              Keep my alerts
            </button>
          )}
        </form>
      )}
      {(view === "saved" || view === "stopped") && (
        <div role="status">
          <p className="mb-5">
            {view === "saved"
              ? "We’ll email you on Mondays when upcoming events match your interests."
              : "You’ve unsubscribed from weekly alerts. Your RSVPs and event reminders haven’t changed."}
          </p>
          <a className={secondary} href="/">
            Browse events
          </a>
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
