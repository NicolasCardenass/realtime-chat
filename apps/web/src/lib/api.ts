export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly fieldErrors: Record<string, string> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const TOKEN_KEY = "chat.token";
const USER_KEY = "chat.user";

/**
 * The JWT lives in localStorage so new tabs and reloads stay signed in. That's
 * readable by any script on the page, so the app renders user content as text
 * only (never as HTML) to keep XSS out.
 */
export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (token: string) => localStorage.setItem(TOKEN_KEY, token),
  clear: () => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  },
};

/** The signed-in user, cached so the app still opens (and queues messages) while offline. */
export const userStore = {
  get(): { id: string; name: string } | null {
    try {
      return JSON.parse(localStorage.getItem(USER_KEY) ?? "null") as {
        id: string;
        name: string;
      } | null;
    } catch {
      return null;
    }
  },
  set: (user: { id: string; name: string }) => localStorage.setItem(USER_KEY, JSON.stringify(user)),
};

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set("Content-Type", "application/json");
  const token = tokenStore.get();
  if (token) headers.set("Authorization", `Bearer ${token}`);

  let response: Response;
  try {
    response = await fetch(path, { ...init, headers });
  } catch {
    throw new ApiError(0, "Can't reach the server. Check your connection.");
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as {
      error?: string;
      fieldErrors?: Record<string, string>;
    };
    throw new ApiError(
      response.status,
      body.error ?? `Request failed (${response.status})`,
      body.fieldErrors,
    );
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}
