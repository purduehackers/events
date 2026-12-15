export interface PublicUser {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
  picture?: string;
}

export interface AuthState {
  configured: boolean;
  user: PublicUser | null;
}

let cachedPromise: Promise<AuthState> | null = null;

export function fetchAuthState(force = false): Promise<AuthState> {
  if (!cachedPromise || force) {
    cachedPromise = fetch("/api/auth/me", { credentials: "same-origin" })
      .then(async (res) => {
        if (!res.ok) return { configured: false, user: null };
        return (await res.json()) as AuthState;
      })
      .catch(() => ({ configured: false, user: null }));
  }
  return cachedPromise;
}

export async function signOut(): Promise<void> {
  try {
    await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "same-origin",
    });
  } finally {
    cachedPromise = Promise.resolve({ configured: true, user: null });
    window.dispatchEvent(new CustomEvent("ph:auth-changed"));
  }
}
