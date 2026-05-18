import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { ApiError } from "../services/api";
import { useAuthStore } from "../store/authStore";

export function LoginPage() {
  const nav = useNavigate();
  const { login, register, token } = useAuthStore();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);

  if (token) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900">
        <p className="text-slate-600 dark:text-slate-400">You are signed in.</p>
        <Link to="/" className="mt-4 inline-block text-indigo-600 hover:underline">
          Back to home
        </Link>
      </div>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      if (mode === "login") await login(email, password);
      else await register(email, password, name || undefined);
      toast.success(mode === "login" ? "Welcome back" : "Account created");
      nav("/");
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Something went wrong";
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const apiBase = import.meta.env.VITE_API_URL?.replace(/\/$/, "") || "";
  const googleHref =
    apiBase.length > 0 ? `${apiBase}/v1/auth/google` : `/api/v1/auth/google`;

  return (
    <div className="mx-auto max-w-md space-y-6 rounded-2xl border border-slate-200 bg-white p-8 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex gap-2 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
        <button
          type="button"
          className={`flex-1 rounded-md py-2 text-sm font-medium ${mode === "login" ? "bg-white shadow dark:bg-slate-700" : ""}`}
          onClick={() => setMode("login")}
        >
          Sign in
        </button>
        <button
          type="button"
          className={`flex-1 rounded-md py-2 text-sm font-medium ${mode === "register" ? "bg-white shadow dark:bg-slate-700" : ""}`}
          onClick={() => setMode("register")}
        >
          Register
        </button>
      </div>
      <form onSubmit={submit} className="space-y-4">
        {mode === "register" && (
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">Name</label>
            <input
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Optional"
            />
          </div>
        )}
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">Email</label>
          <input
            type="email"
            required
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">Password</label>
          <input
            type="password"
            required
            minLength={8}
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
        >
          {loading ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
        </button>
      </form>
      <div className="relative text-center text-xs text-slate-500 before:absolute before:inset-y-1/2 before:left-0 before:right-0 before:-z-10 before:h-px before:bg-slate-200 dark:before:bg-slate-700">
        <span className="bg-white px-2 dark:bg-slate-900">or</span>
      </div>
      <a
        href={googleHref}
        className="flex w-full items-center justify-center rounded-lg border border-slate-200 py-2.5 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
      >
        Continue with Google
      </a>
    </div>
  );
}
