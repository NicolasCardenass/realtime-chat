import { loginSchema, registerSchema } from "@chat/protocol";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useAuth } from "../auth/AuthContext";
import { Field } from "../components/Field";
import { ApiError } from "../lib/api";

type Mode = "login" | "register";

const COPY = {
  login: {
    title: "Welcome back",
    action: "Sign in",
    switchText: "New here?",
    switchLink: "Create an account",
    to: "/register",
  },
  register: {
    title: "Create your account",
    action: "Create account",
    switchText: "Already have an account?",
    switchLink: "Sign in",
    to: "/login",
  },
} as const;

export function AuthPage({ mode }: { mode: Mode }) {
  const auth = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string>();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const copy = COPY[mode];

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    // Same schemas as the server, so errors show before the request is even sent.
    const parsed = (mode === "login" ? loginSchema : registerSchema).safeParse(values);
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) errors[String(issue.path[0])] ??= issue.message;
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    setError(undefined);
    setPending(true);
    try {
      if (mode === "login") await auth.login(parsed.data as { email: string; password: string });
      else await auth.register(parsed.data as { name: string; email: string; password: string });
      navigate("/", { replace: true });
    } catch (caught) {
      if (caught instanceof ApiError) {
        setError(caught.message);
        setFieldErrors(caught.fieldErrors);
      } else {
        setError("Something went wrong. Please try again.");
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="grid min-h-full place-items-center bg-slate-50 px-4">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <p className="text-sm font-semibold text-indigo-600">Realtime Chat</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">{copy.title}</h1>
        <form onSubmit={onSubmit} noValidate className="mt-6 space-y-4">
          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}
          {mode === "register" && (
            <Field label="Name" name="name" autoComplete="name" error={fieldErrors.name} />
          )}
          <Field
            label="Email"
            name="email"
            type="email"
            autoComplete="email"
            error={fieldErrors.email}
          />
          <Field
            label="Password"
            name="password"
            type="password"
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            error={fieldErrors.password}
          />
          <button
            type="submit"
            disabled={pending}
            className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
          >
            {pending ? "Please wait…" : copy.action}
          </button>
        </form>
        <p className="mt-6 text-center text-sm text-slate-500">
          {copy.switchText}{" "}
          <Link to={copy.to} className="font-medium text-indigo-600 hover:underline">
            {copy.switchLink}
          </Link>
        </p>
      </div>
    </main>
  );
}
