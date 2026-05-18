import { Link } from "react-router-dom";
import { useMemo, useState } from "react";

const categories = [
  {
    title: "Compress",
    desc: "Optimize images, fonts, metadata",
    href: "#",
    color: "from-rose-500/20 to-orange-500/10",
  },
  {
    title: "Convert",
    desc: "PDF ↔ Office, images",
    href: "#",
    color: "from-amber-500/20 to-yellow-500/10",
  },
  {
    title: "AI PDF",
    desc: "Chat, summarize, translate, RAG",
    href: "#",
    color: "from-violet-500/20 to-fuchsia-500/10",
  },
  {
    title: "Organize",
    desc: "Merge, split, rotate, reorder",
    href: "/tools/merge",
    color: "from-emerald-500/20 to-teal-500/10",
  },
  {
    title: "View & Edit",
    desc: "Annotate, forms, watermark",
    href: "#",
    color: "from-sky-500/20 to-blue-500/10",
  },
  {
    title: "Sign",
    desc: "Draw or request signatures",
    href: "#",
    color: "from-indigo-500/20 to-purple-500/10",
  },
  {
    title: "Security",
    desc: "Protect, unlock, flatten",
    href: "#",
    color: "from-slate-500/20 to-zinc-500/10",
  },
  {
    title: "Scan",
    desc: "Camera to PDF",
    href: "#",
    color: "from-cyan-500/20 to-emerald-500/10",
  },
];

export function DashboardPage() {
  const [q, setQ] = useState("");
  const filtered = useMemo(() => {
    if (!q.trim()) return categories;
    const s = q.toLowerCase();
    return categories.filter((c) => c.title.toLowerCase().includes(s) || c.desc.toLowerCase().includes(s));
  }, [q]);

  return (
    <div className="space-y-10">
      <section className="rounded-2xl bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-500 p-8 text-white shadow-lg shadow-indigo-500/25">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">All your PDF tools in one place</h1>
        <p className="mt-3 max-w-2xl text-indigo-100">
          Merge, split, compress, convert, and explore AI-assisted workflows. Backend routes are live for upload, merge,
          and split — more tools ship incrementally.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            to="/tools/merge"
            className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-indigo-700 shadow hover:bg-indigo-50"
          >
            Merge PDFs
          </Link>
          <Link
            to="/tools/split"
            className="rounded-lg border border-white/40 px-4 py-2 text-sm font-medium text-white hover:bg-white/10"
          >
            Split PDF
          </Link>
        </div>
      </section>

      <div>
        <label className="sr-only" htmlFor="tool-search">
          Search tools
        </label>
        <input
          id="tool-search"
          placeholder="Search tools…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 dark:border-slate-700 dark:bg-slate-900"
        />
      </div>

      <section>
        <h2 className="mb-4 text-lg font-semibold text-slate-900 dark:text-white">Categories</h2>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filtered.map((c) => (
            <li key={c.title}>
              <Link
                to={c.href}
                className={`flex h-full flex-col rounded-2xl border border-slate-200/80 bg-gradient-to-br ${c.color} p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md dark:border-slate-800`}
              >
                <span className="font-semibold text-slate-900 dark:text-white">{c.title}</span>
                <span className="mt-1 text-sm text-slate-600 dark:text-slate-400">{c.desc}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
