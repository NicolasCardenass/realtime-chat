import { useAuth } from "../auth/AuthContext";

export function HomePage() {
  const { user, logout } = useAuth();
  return (
    <main className="grid min-h-full place-items-center bg-slate-50">
      <div className="text-center">
        <p className="text-slate-600">Signed in as {user?.name}</p>
        <button
          type="button"
          onClick={logout}
          className="mt-4 text-sm font-medium text-indigo-600 hover:underline"
        >
          Sign out
        </button>
      </div>
    </main>
  );
}
