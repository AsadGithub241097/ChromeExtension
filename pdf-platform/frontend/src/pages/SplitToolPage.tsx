import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import { listFiles, splitPdf, type StoredFile } from "../services/files";
import { useAuthStore } from "../store/authStore";

function parseRanges(input: string): { start: number; end: number }[] | null {
  const parts = input
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const ranges: { start: number; end: number }[] = [];
  for (const p of parts) {
    const m = /^(\d+)\s*-\s*(\d+)$/.exec(p);
    if (!m) return null;
    const start = Number(m[1]);
    const end = Number(m[2]);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
    ranges.push({ start, end });
  }
  return ranges.length ? ranges : null;
}

export function SplitToolPage() {
  const token = useAuthStore((s) => s.token);
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [fileId, setFileId] = useState<string>("");
  const [rangesText, setRangesText] = useState("1-1");
  const [baseName, setBaseName] = useState("split");
  const [loading, setLoading] = useState(false);

  const refresh = async () => {
    if (!token) return;
    const res = await listFiles(token);
    setFiles(res.items);
    if (!fileId && res.items[0]) setFileId(res.items[0].id);
  };

  useEffect(() => {
    void refresh();
  }, [token]);

  const run = async () => {
    if (!token) {
      toast.error("Sign in required");
      return;
    }
    const ranges = parseRanges(rangesText);
    if (!ranges) {
      toast.error('Invalid ranges. Use e.g. "1-3,5-7"');
      return;
    }
    if (!fileId) {
      toast.error("Select a PDF");
      return;
    }
    setLoading(true);
    try {
      const { blob, filename } = await splitPdf(fileId, ranges, baseName || undefined, token);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Split complete — download started");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Split failed");
    } finally {
      setLoading(false);
    }
  };

  if (!token) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-100">
        Please <Link to="/login" className="font-semibold underline">sign in</Link> to split PDFs.
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Split PDF</h1>
        <p className="mt-1 text-slate-600 dark:text-slate-400">Choose a file and page ranges (1-based). Multiple ranges return a ZIP.</p>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <label className="text-xs font-medium text-slate-600 dark:text-slate-400">PDF</label>
        <select
          className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          value={fileId}
          onChange={(e) => setFileId(e.target.value)}
        >
          {files.map((f) => (
            <option key={f.id} value={f.id}>
              {f.originalName}
            </option>
          ))}
        </select>
        <p className="mt-2 text-xs text-slate-500">
          Need a new file?{" "}
          <Link to="/tools/merge" className="text-indigo-600 hover:underline">
            Upload on the merge page
          </Link>
          .
        </p>

        <label className="mt-4 block text-xs font-medium text-slate-600 dark:text-slate-400">
          Page ranges (comma-separated)
        </label>
        <input
          className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          value={rangesText}
          onChange={(e) => setRangesText(e.target.value)}
          placeholder="1-3, 5-5"
        />

        <label className="mt-4 block text-xs font-medium text-slate-600 dark:text-slate-400">Base name for parts</label>
        <input
          className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          value={baseName}
          onChange={(e) => setBaseName(e.target.value)}
        />

        <button
          type="button"
          disabled={loading}
          onClick={() => void run()}
          className="mt-6 w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
        >
          {loading ? "Splitting…" : "Split & download"}
        </button>
      </div>
    </div>
  );
}
