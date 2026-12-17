import type { AuthResponse, LoginInput, RegisterInput, UserDto } from "@chat/protocol";
import { createContext, use, useCallback, useEffect, useMemo, useState } from "react";
import { api, ApiError, tokenStore } from "../lib/api";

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
  const [user, setUser] = useState<UserDto | null>(null);
  const [loading, setLoading] = useState(token !== null);

  // Validate a token saved by an earlier visit.
  useEffect(() => {
    if (!token || user) return;
    let active = true;
    api<UserDto>("/api/auth/me")
      .then((me) => active && setUser(me))
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof ApiError && error.status === 401) {
          tokenStore.clear();
          setToken(null);
        }
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [token, user]);

  const signIn = useCallback(async (path: string, input: LoginInput | RegisterInput) => {
    const response = await api<AuthResponse>(path, { method: "POST", body: JSON.stringify(input) });
    tokenStore.set(response.token);
    setToken(response.token);
    setUser(response.user);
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
