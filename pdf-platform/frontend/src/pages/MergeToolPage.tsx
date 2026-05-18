import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import { listFiles, mergePdfs, uploadFile, type StoredFile } from "../services/files";
import { useAuthStore } from "../store/authStore";

export function MergeToolPage() {
  const token = useAuthStore((s) => s.token);
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [outputName, setOutputName] = useState("merged.pdf");
  const [loading, setLoading] = useState(false);
  const [uploadPct, setUploadPct] = useState<number | null>(null);

  const refresh = async () => {
    if (!token) return;
    const res = await listFiles(token);
    setFiles(res.items);
  };

  useEffect(() => {
    void refresh();
  }, [token]);

  const toggle = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const move = (id: string, dir: -1 | 1) => {
    setSelected((prev) => {
      const i = prev.indexOf(id);
      if (i < 0) return prev;
      const j = i + dir;
      if (j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  };

  const runMerge = async () => {
    if (!token) {
      toast.error("Sign in required");
      return;
    }
    if (selected.length < 2) {
      toast.error("Select at least two PDFs");
      return;
    }
    setLoading(true);
    try {
      const { blob, filename } = await mergePdfs(selected, outputName || undefined, token);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Merged — download started");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Merge failed");
    } finally {
      setLoading(false);
    }
  };

  if (!token) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-100">
        Please <Link to="/login" className="font-semibold underline">sign in</Link> to merge PDFs.
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Merge PDF</h1>
        <p className="mt-1 text-slate-600 dark:text-slate-400">Upload PDFs, select two or more, set order, then download.</p>
      </div>

      <div
        className="rounded-2xl border-2 border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-900"
        onDragOver={(e) => e.preventDefault()}
        onDrop={async (e) => {
          e.preventDefault();
          if (!token) return;
          const dropped = [...e.dataTransfer.files].filter((f) => f.type === "application/pdf" || f.name.endsWith(".pdf"));
          for (const f of dropped) {
            try {
              setUploadPct(0);
              await uploadFile(f, token, setUploadPct);
              toast.success(`Uploaded ${f.name}`);
            } catch (err) {
              toast.error(err instanceof Error ? err.message : "Upload failed");
            } finally {
              setUploadPct(null);
            }
          }
          await refresh();
        }}
      >
        <p className="text-sm text-slate-600 dark:text-slate-400">Drag & drop PDFs here or choose a file</p>
        <label className="mt-3 inline-block cursor-pointer rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500">
          Browse
          <input
            type="file"
            accept="application/pdf,.pdf"
            multiple
            className="hidden"
            onChange={async (e) => {
              if (!token || !e.target.files?.length) return;
              for (const f of e.target.files) {
                try {
                  setUploadPct(0);
                  await uploadFile(f, token, setUploadPct);
                  toast.success(`Uploaded ${f.name}`);
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Upload failed");
                }
              }
              setUploadPct(null);
              e.target.value = "";
              await refresh();
            }}
          />
        </label>
        {uploadPct !== null && <p className="mt-2 text-xs text-slate-500">Uploading… {uploadPct}%</p>}
      </div>

      <div className="grid gap-8 lg:grid-cols-2">
        <div>
          <h2 className="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-200">Library</h2>
          <ul className="max-h-72 space-y-2 overflow-auto rounded-xl border border-slate-200 p-3 dark:border-slate-800">
            {files.length === 0 && <li className="text-sm text-slate-500">No files yet — upload above.</li>}
            {files.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-2 text-sm">
                <label className="flex flex-1 cursor-pointer items-center gap-2">
                  <input type="checkbox" checked={selected.includes(f.id)} onChange={() => toggle(f.id)} />
                  <span className="truncate">{f.originalName}</span>
                </label>
                <span className="text-xs text-slate-400">{(f.sizeBytes / 1024).toFixed(0)} KB</span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2 className="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-200">Merge order</h2>
          <ol className="max-h-72 space-y-2 overflow-auto rounded-xl border border-slate-200 p-3 dark:border-slate-800">
            {selected.length === 0 && <li className="text-sm text-slate-500">Select files from the library.</li>}
            {selected.map((id) => {
              const f = files.find((x) => x.id === id);
              return (
                <li key={id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2 py-1 dark:bg-slate-800/80">
                  <span className="truncate text-sm">{f?.originalName ?? id}</span>
                  <span className="flex shrink-0 gap-1">
                    <button type="button" className="rounded border px-1 text-xs dark:border-slate-600" onClick={() => move(id, -1)}>
                      Up
                    </button>
                    <button type="button" className="rounded border px-1 text-xs dark:border-slate-600" onClick={() => move(id, 1)}>
                      Down
                    </button>
                  </span>
                </li>
              );
            })}
          </ol>
          <div className="mt-4">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">Output filename</label>
            <input
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              value={outputName}
              onChange={(e) => setOutputName(e.target.value)}
            />
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void runMerge()}
            className="mt-4 w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            {loading ? "Merging…" : "Merge & download"}
          </button>
        </div>
      </div>
    </div>
  );
}
