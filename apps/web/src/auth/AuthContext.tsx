import type { AuthResponse, LoginInput, RegisterInput, UserDto } from "@chat/protocol";
import { createContext, use, useCallback, useEffect, useMemo, useState } from "react";
import { api, ApiError, tokenStore, userStore } from "../lib/api";

type AuthState = {
  user: UserDto | null;
  token: string | null;
  /** True while a stored token is being checked on startup. */
  loading: boolean;
  login(input: LoginInput): Promise<void>;
  register(input: RegisterInput): Promise<void>;
  logout(): void;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState(tokenStore.get);
  // Start from the cached user so a reload while offline doesn't sign the user out.
  const [user, setUser] = useState<UserDto | null>(() => (token ? userStore.get() : null));
  const [checked, setChecked] = useState(false);
  const loading = token !== null && user === null && !checked;

  // Validate a token saved by an earlier visit (once per token).
  useEffect(() => {
    if (!token || checked) return;
    let active = true;
    api<UserDto>("/api/auth/me")
      .then((me) => {
        if (!active) return;
        userStore.set(me);
        setUser(me);
      })
      .catch((error: unknown) => {
        if (!active) return;
        // Only a rejected token signs out; being offline keeps the cached session.
        if (error instanceof ApiError && error.status === 401) {
          tokenStore.clear();
          setToken(null);
          setUser(null);
        }
      })
      .finally(() => active && setChecked(true));
    return () => {
      active = false;
    };
  }, [token, checked]);

  const signIn = useCallback(async (path: string, input: LoginInput | RegisterInput) => {
    const response = await api<AuthResponse>(path, { method: "POST", body: JSON.stringify(input) });
    tokenStore.set(response.token);
    userStore.set(response.user);
    setToken(response.token);
    setUser(response.user);
    setChecked(true);
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      user,
      token,
      loading,
      login: (input) => signIn("/api/auth/login", input),
      register: (input) => signIn("/api/auth/register", input),
      logout: () => {
        tokenStore.clear();
        setToken(null);
        setUser(null);
      },
    }),
    [user, token, loading, signIn],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): AuthState {
  const context = use(AuthContext);
  if (!context) throw new Error("useAuth must be used inside <AuthProvider>");
  return context;
}
