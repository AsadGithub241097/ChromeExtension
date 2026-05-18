import { getPdfjs, copyPdfDataForPdfjs } from "./pdfjs.mjs";

/**
 * Embeddable PDF reader: file pick, scrollable rendered pages, text search highlights.
 * @param {HTMLElement} root
 * @param {{ showToolkitLink?: boolean }} [options]
 * @returns {() => void} Teardown (destroys pdf.js document and clears root)
 */
export function mountPdfReaderUi(root, options = {}) {
  const { showToolkitLink = false } = options;
  const isBody = root === document.body;

  root.className = isBody
    ? "pdf-reader-embed flex min-h-screen flex-col bg-slate-50 text-slate-900 dark:bg-void dark:text-white/[0.92]"
    : "pdf-reader-embed flex min-h-[280px] flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white/85 text-slate-900 shadow-md backdrop-blur-2xl dark:border-white/[0.1] dark:bg-white/[0.03] dark:text-white/[0.92] dark:shadow-float";

  const header = document.createElement("header");
  header.className =
    "pdf-reader-bar sticky top-0 z-20 flex flex-wrap items-center gap-3 border-b border-slate-200/90 bg-white/85 px-3 py-3 backdrop-blur-xl dark:border-white/[0.08] dark:bg-black/30";

  if (showToolkitLink) {
    const a = document.createElement("a");
    a.href = "dashboard.html";
    a.className =
      "shrink-0 text-sm font-semibold text-violet-700 transition-opacity duration-350 ease-premium hover:text-violet-900 dark:text-violet-300 dark:hover:text-violet-200";
    a.textContent = "← Toolkit";
    header.appendChild(a);
  }

  const fileInp = document.createElement("input");
  fileInp.type = "file";
  fileInp.accept = "application/pdf";
  fileInp.className =
    "max-w-[220px] text-xs text-slate-600 file:mr-2 file:rounded-lg file:border-0 file:bg-gradient-to-b file:from-violet-500 file:to-violet-700 file:px-2.5 file:py-1.5 file:text-xs file:font-semibold file:text-white file:shadow-glow-sm file:transition-transform file:duration-350 file:ease-premium hover:file:scale-[1.02] dark:text-white/65";

  const searchInp = document.createElement("input");
  searchInp.type = "search";
  searchInp.placeholder = "Search in extracted text…";
  searchInp.className =
    "min-w-[180px] flex-1 rounded-xl border border-slate-200/95 bg-white/90 px-3 py-2 text-sm font-medium text-slate-900 placeholder:text-slate-400 backdrop-blur-md transition-all duration-350 ease-premium focus:border-violet-400/50 focus:outline-none focus:ring-2 focus:ring-violet-400/30 dark:border-white/[0.1] dark:bg-white/[0.04] dark:text-white/90 dark:placeholder:text-white/35 dark:focus:border-violet-400/40 dark:focus:ring-violet-500/25";

  const meta = document.createElement("span");
  meta.className = "shrink-0 text-xs font-medium text-slate-500 dark:text-white/45";

  header.appendChild(fileInp);
  header.appendChild(searchInp);
  header.appendChild(meta);

  const pagesEl = document.createElement("div");
  pagesEl.className =
    "pdf-reader-pages scrollbar-frost max-h-[min(70vh,720px)] overflow-y-auto overscroll-contain px-2 pb-6";

  root.appendChild(header);
  root.appendChild(pagesEl);

  let pdfRef = null;
  let extracted = "";

  const onFileChange = async () => {
    const f = fileInp.files?.[0];
    if (!f) return;
    pagesEl.innerHTML = "";
    extracted = "";
    meta.textContent = "";
    if (pdfRef) {
      try {
        await pdfRef.destroy();
      } catch {
        /* ignore */
      }
      pdfRef = null;
    }

    const pdfjs = await getPdfjs();
    const data = copyPdfDataForPdfjs(new Uint8Array(await f.arrayBuffer()));
    pdfRef = await pdfjs.getDocument({ data }).promise;
    meta.textContent = `${pdfRef.numPages} pages`;

    const frag = document.createDocumentFragment();
    for (let i = 1; i <= pdfRef.numPages; i++) {
      const page = await pdfRef.getPage(i);
      const scale = 1.2;
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvasContext: ctx, viewport }).promise;

      const wrap = document.createElement("div");
      wrap.className =
        "pdf-page-wrap my-4 mx-auto max-w-4xl overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-md backdrop-blur-sm transition-shadow duration-350 ease-premium dark:border-white/[0.1] dark:bg-white/[0.03] dark:shadow-float";
      wrap.dataset.page = String(i);

      const titleRow = document.createElement("div");
      titleRow.className =
        "border-b border-slate-200/80 bg-slate-50/95 px-3 py-2 text-xs font-semibold text-slate-500 dark:border-white/[0.06] dark:bg-white/[0.04] dark:text-white/45";
      titleRow.textContent = `Page ${i}`;

      wrap.appendChild(titleRow);
      wrap.appendChild(canvas);
      frag.appendChild(wrap);

      const tc = await page.getTextContent();
      const text = tc.items.map((it) => ("str" in it ? it.str : "")).join(" ");
      extracted += `\n--- Page ${i} ---\n${text}`;
    }
    pagesEl.appendChild(frag);
    runSearch();
  };

  const runSearch = () => {
    const needle = searchInp.value.trim().toLowerCase();
    pagesEl.querySelectorAll(".pdf-page-wrap").forEach((el) => {
      el.classList.remove("pdf-page-wrap--hit");
      if (!needle) return;
      const n = el.dataset.page;
      const block = extracted.split(`--- Page ${n} ---`)[1]?.split("--- Page")[0] || "";
      if (block.toLowerCase().includes(needle)) {
        el.classList.add("pdf-page-wrap--hit");
      }
    });
  };

  const onFileChangeWrapper = () => void onFileChange().catch((e) => console.error(e));

  fileInp.addEventListener("change", onFileChangeWrapper);
  searchInp.addEventListener("input", runSearch);

  return () => {
    fileInp.removeEventListener("change", onFileChangeWrapper);
    searchInp.removeEventListener("input", runSearch);
    if (pdfRef) {
      pdfRef.destroy().catch(() => {});
      pdfRef = null;
    }
    root.replaceChildren();
    root.className = "";
  };
}
