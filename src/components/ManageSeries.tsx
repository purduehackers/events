import { useEffect, useState } from "react";
import { cancelDate, requestSeries, type SeriesDate, type Subscription } from "@/utilities/series";
import { forgetCancelledDate } from "@/utilities/rsvpStorage";

const dateFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Indiana/Indianapolis",
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

const button =
  "font-pixel text-sm px-3 py-2 border border-zinc-500 cursor-pointer hover:border-white disabled:opacity-60 focus-visible:outline-yellow";
const heading = "font-pixel text-2xl sm:text-3xl mb-3 text-balance [overflow-wrap:anywhere]";

export default function ManageSeries() {
  const [series, setSeries] = useState<Subscription>();
  const [message, setMessage] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState("");

  useEffect(() => {
    // The credential stays in the URL fragment until the client POSTs it.
    // Visiting this page (including email link previews) never cancels anything.
    const key = window.location.hash.slice(1);
    if (!/^[a-f0-9]{48}$/.test(key)) {
      setMessage("Open the personal link in your confirmation email to manage your RSVPs.");
      return;
    }
    setToken(key);
    requestSeries(key, "status")
      .then(setSeries)
      .catch(() => setMessage("We couldn't load your dates. Refresh this page to try again."));
  }, []);

  async function skip(date: SeriesDate) {
    if (!series?.active) return;
    setBusy(true);
    setMessage("");
    try {
      await cancelDate(date.cancelToken);
      forgetCancelledDate(date.cancelToken);
      setSeries({ ...series, dates: series.dates.filter((item) => item.id !== date.id) });
      setMessage(`Skipped ${date.name}. You're still subscribed.`);
    } catch {
      setMessage("Couldn't skip this date. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    setBusy(true);
    setMessage("");
    try {
      const result = await requestSeries(token, "stop");
      if (result.active) throw new Error();
      setSeries(result);
      setMessage(
        "We've removed upcoming automatic RSVPs. Dates you signed up for yourself are unchanged.",
      );
    } catch {
      setMessage("Couldn't stop your subscription. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!series) return <p role="status">{message || "Loading your dates…"}</p>;
  if (!series.active)
    return (
      <>
        <h1 className={heading}>Subscription inactive</h1>
        <p role="status" className="font-subtext">
          {message || "This link no longer has an active subscription."}
        </p>
        <a href="/" className="inline-block mt-6 text-yellow underline underline-offset-4">
          Browse events
        </a>
      </>
    );

  const original = series.dates.find((date) => !date.automatic);
  return (
    <>
      <h1 className={heading}>{series.name}</h1>
      <p className="font-subtext text-sm leading-relaxed text-zinc-300">
        We’ll add you to the guest list as new dates are published. You can skip any date and stay
        subscribed.
      </p>
      <ul className="my-6 list-none pl-0 border-t border-zinc-700">
        {series.dates.map((date) => (
          <li
            key={date.id}
            className="flex items-center justify-between gap-3 border-b border-zinc-700 py-4"
          >
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <p className="font-bold">{date.name}</p>
              <time dateTime={date.start} className="font-subtext text-sm text-zinc-300">
                {dateFormat.format(new Date(date.start))}
                {"\u00a0ET"}
              </time>
            </div>
            <button
              type="button"
              className={button}
              disabled={busy || confirm}
              aria-label={`Skip ${date.name}`}
              onClick={() => skip(date)}
            >
              Skip
            </button>
          </li>
        ))}
        {!series.dates.length && <li className="py-4 text-sm">No upcoming RSVPs yet.</li>}
      </ul>
      {message && (
        <p className="mb-4 text-sm text-yellow" role="status">
          {message}
        </p>
      )}
      {confirm ? (
        <div>
          <p className="font-subtext mb-4 text-sm">
            Stop automatic RSVPs for {series.name}? We’ll remove the dates added automatically.
            {original && (
              <>
                {" "}
                You’ll keep your RSVP for <strong>{original.name}</strong>.
              </>
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              className={`${button} bg-purple-700 border-transparent`}
              disabled={busy}
              onClick={stop}
            >
              {busy ? "Stopping…" : "Yes, stop"}
            </button>
            <button className={button} disabled={busy} onClick={() => setConfirm(false)}>
              Keep subscription
            </button>
          </div>
        </div>
      ) : (
        <button
          className="cursor-pointer text-sm underline underline-offset-4 text-zinc-300 hover:text-white focus-visible:outline-yellow"
          disabled={busy}
          onClick={() => setConfirm(true)}
        >
          Stop automatic RSVPs
        </button>
      )}
    </>
  );
}
