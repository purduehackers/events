import { useEffect, useState } from "react";
import { fetchAuthState, type PublicUser } from "@/utilities/authClient";

export default function AccountMenu() {
  const [configured, setConfigured] = useState(false);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [ready, setReady] = useState(false);
  const [currentPath, setCurrentPath] = useState("/my-events");

  useEffect(() => {
    setCurrentPath(window.location.pathname + window.location.search);

    const load = (force = false) => {
      void fetchAuthState(force).then((state) => {
        setConfigured(state.configured);
        setUser(state.user);
        setReady(true);
      });
    };

    load();
    const onAuthChanged = () => load(true);
    window.addEventListener("ph:auth-changed", onAuthChanged);
    return () => window.removeEventListener("ph:auth-changed", onAuthChanged);
  }, []);

  if (!ready || !configured) return null;

  if (user) {
    const firstName = user.name.split(/\s+/)[0] || "My Events";
    return (
      <a
        href="/my-events"
        className="inline-flex items-center gap-1.5 px-2 py-0.5 uppercase text-xs sm:text-sm font-pixel font-normal text-black dark:text-white border-1 border-black/80 dark:border-white/85 bg-white/80 dark:bg-(--gray-900) hover:border-purple-700 dark:hover:border-yellow transition-colors duration-150 whitespace-nowrap"
        title={`Signed in as ${user.email}`}
      >
        {user.picture && (
          <img
            src={user.picture}
            alt=""
            className="w-3.5 h-3.5 object-cover border-1 border-black dark:border-white shrink-0"
          />
        )}
        <span className="hidden md:inline">{firstName}</span>
        <span className="md:hidden">Events</span>
      </a>
    );
  }

  return (
    <a
      href={`/api/auth/login?next=${encodeURIComponent(currentPath || "/my-events")}`}
      className="inline-flex items-center px-2 py-0.5 uppercase text-xs sm:text-sm font-pixel font-normal text-black/85 dark:text-white/90 border-1 border-black/80 dark:border-white/85 bg-white/80 dark:bg-(--gray-900) hover:border-purple-700 dark:hover:border-yellow transition-colors duration-150 whitespace-nowrap"
    >
      Sign in
    </a>
  );
}
