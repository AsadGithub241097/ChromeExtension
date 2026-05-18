import { Link, NavLink, Outlet } from "react-router-dom";
import { toast } from "sonner";
import { useAuthStore } from "../store/authStore";
import { useUiStore } from "../store/uiStore";

const navCls = ({ isActive }: { isActive: boolean }) =>
  `rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
    isActive
      ? "bg-indigo-100 text-indigo-900 dark:bg-indigo-500/20 dark:text-indigo-100"
      : "text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
  }`;

export function AppShell() {
  const { user, logout, token } = useAuthStore();
  const { dark, toggleDark } = useUiStore();

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-10 border-b border-slate-200/80 bg-white/80 backdrop-blur dark:border-slate-800 dark:bg-slate-950/80">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <Link to="/" className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
            <img src="/vite.svg" alt="" className="h-8 w-8" />
            PDF Platform
          </Link>
          <nav className="flex flex-wrap items-center gap-1">
            <NavLink to="/" className={navCls} end>
              Home
            </NavLink>
            <NavLink to="/tools/merge" className={navCls}>
              Merge
            </NavLink>
            <NavLink to="/tools/split" className={navCls}>
              Split
            </NavLink>
          </nav>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                toggleDark();
                toast.message(dark ? "Light mode" : "Dark mode");
              }}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm dark:border-slate-700"
            >
              {dark ? "Light" : "Dark"}
            </button>
            {token && user ? (
              <>
                <span className="hidden text-sm text-slate-500 sm:inline dark:text-slate-400">{user.email}</span>
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    toast.success("Signed out");
                  }}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm text-white dark:bg-indigo-500"
                >
                  Sign out
                </button>
              </>
            ) : (
              <Link
                to="/login"
                className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500"
              >
                Sign in
              </Link>
            )}
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        <Outlet />
      </main>
      <footer className="border-t border-slate-200 py-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
        PDF Platform — modular API + incremental tools
      </footer>
    </div>
  );
}
