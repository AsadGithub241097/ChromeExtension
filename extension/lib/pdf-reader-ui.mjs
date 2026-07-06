import { getPdfjs, copyPdfDataForPdfjs } from "./pdfjs.mjs";

/**
 * Embeddable PDF reader.
 * @param {HTMLElement} root
 * @param {{
 *   showToolkitLink?: boolean;
 *   chromeless?: boolean;
 *   fileInput?: HTMLInputElement;
 *   searchInput?: HTMLInputElement;
 * }} [options]
 * @returns {() => void} Teardown
 */
export function mountPdfReaderUi(root, options = {}) {
  const { showToolkitLink = false, chromeless = false } = options;
  const isBody = root === document.body;
  const useChromeless = chromeless && !isBody;

  root.className = isBody
    ? "pdf-reader-embed flex min-h-screen flex-col bg-slate-50 text-slate-900 dark:bg-void dark:text-white/[0.92]"
    : "pdf-reader-embed preview-paginated flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden";

  /** @type {HTMLInputElement} */
  let fileInp;
  /** @type {HTMLInputElement} */
  let searchInp;
  /** @type {HTMLElement | null} */
  let meta = null;

  if (!useChromeless) {
    const header = document.createElement("header");
    header.className =
      "pdf-reader-bar shrink-0 z-20 flex flex-wrap items-center gap-2 border-b border-slate-200/90 bg-white/85 px-3 py-2.5 backdrop-blur-xl dark:border-white/[0.08] dark:bg-black/30 sm:gap-3 sm:px-4 sm:py-3";

    if (showToolkitLink) {
      const a = document.createElement("a");
      a.href = "dashboard.html";
      a.className =
        "shrink-0 text-sm font-semibold text-violet-700 transition-opacity duration-350 ease-premium hover:text-violet-900 dark:text-violet-300 dark:hover:text-violet-200";
      a.textContent = "← Toolkit";
      header.appendChild(a);
    }

    fileInp = document.createElement("input");
    fileInp.type = "file";
    fileInp.accept = "application/pdf";
    fileInp.className =
      "max-w-[min(100%,220px)] text-xs text-slate-600 file:mr-2 file:rounded-lg file:border-0 file:bg-gradient-to-b file:from-violet-500 file:to-violet-700 file:px-2.5 file:py-1.5 file:text-xs file:font-semibold file:text-white file:shadow-glow-sm file:transition-transform file:duration-350 file:ease-premium hover:file:scale-[1.02] dark:text-white/65";

    searchInp = document.createElement("input");
    searchInp.type = "search";
    searchInp.placeholder = "Search in extracted text…";
    searchInp.className =
      "min-w-[140px] flex-1 rounded-xl border border-slate-200/95 bg-white/90 px-3 py-2 text-sm font-medium text-slate-900 placeholder:text-slate-400 backdrop-blur-md transition-all duration-350 ease-premium focus:border-violet-400/50 focus:outline-none focus:ring-2 focus:ring-violet-400/30 dark:border-white/[0.1] dark:bg-white/[0.04] dark:text-white/90 dark:placeholder:text-white/35 dark:focus:border-violet-400/40 dark:focus:ring-violet-500/25";

    meta = document.createElement("span");
    meta.className = "w-full shrink-0 text-xs font-medium text-slate-500 sm:w-auto dark:text-white/45";

    header.appendChild(fileInp);
    header.appendChild(searchInp);
    header.appendChild(meta);
    root.appendChild(header);
  } else {
    if (!options.fileInput || !options.searchInput) {
      throw new Error("chromeless PDF reader requires fileInput and searchInput");
    }
    fileInp = options.fileInput;
    searchInp = options.searchInput;
  }

  const viewport = document.createElement("div");
  viewport.className = isBody
    ? "pdf-reader-pages scrollbar-frost flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-2 pb-6"
    : "preview-page-viewport relative flex h-full min-h-0 w-full flex-1 items-center justify-center overflow-hidden";

  const pager = document.createElement("div");
  pager.className = isBody ? "hidden" : "preview-pagination";
  const btnPrev = pagerBtn("←");
  const btnNext = pagerBtn("→");
  const pageInp = document.createElement("input");
  pageInp.type = "number";
  pageInp.min = "1";
  pageInp.className = "preview-page-input";
  const pageOf = document.createElement("span");
  pageOf.className = "preview-page-of";
  if (!isBody) {
    pager.append(btnPrev, pageInp, pageOf, btnNext);
    viewport.appendChild(pager);
  }

  root.appendChild(viewport);

  let pdfRef = null;
  let extracted = "";
  let pageIndex = 0;
  let renderGen = 0;
  /** @type {HTMLCanvasElement | null} */
  let liveCanvas = null;

  function viewportSize() {
    const pagerH = pager.offsetHeight || 48;
    const rect = root.getBoundingClientRect();
    return {
      maxW: Math.max(200, rect.width - 8),
      maxH: Math.max(280, rect.height - pagerH - 8),
    };
  }

  function syncPager() {
    if (isBody || !pdfRef) return;
    const n = pdfRef.numPages;
    btnPrev.disabled = pageIndex <= 0;
    btnNext.disabled = pageIndex >= n - 1;
    pageInp.disabled = n <= 0;
    pageInp.max = String(Math.max(1, n));
    pageInp.value = String(n ? pageIndex + 1 : 1);
    pageOf.textContent = n ? `of ${n}` : "";
  }

  async function renderEmbeddedPage() {
    if (isBody || !pdfRef) return;
    const gen = ++renderGen;
    const pageNum = pageIndex + 1;
    const { maxW, maxH } = viewportSize();

    if (!liveCanvas) {
      liveCanvas = document.createElement("canvas");
      liveCanvas.className = "preview-page-canvas";
      viewport.insertBefore(liveCanvas, pager);
    }

    try {
      const page = await pdfRef.getPage(pageNum);
      if (gen !== renderGen) return;
      const vp1 = page.getViewport({ scale: 1 });
      const scale = Math.min(maxW / vp1.width, maxH / vp1.height, 4);
      const vp2 = page.getViewport({ scale });
      liveCanvas.width = vp2.width;
      liveCanvas.height = vp2.height;
      const ctx = liveCanvas.getContext("2d");
      await page.render({ canvasContext: ctx, viewport: vp2 }).promise;
    } catch {
      if (gen !== renderGen) return;
      const ctx = liveCanvas.getContext("2d");
      liveCanvas.width = 200;
      liveCanvas.height = 32;
      ctx?.fillText("Render failed", 4, 20);
    }
    syncPager();
  }

  async function renderScrollAllPages() {
    if (!isBody || !pdfRef) return;
    const gen = ++renderGen;
    viewport.innerHTML = "";
    if (!isBody) viewport.appendChild(pager);
    liveCanvas = null;
    const frag = document.createDocumentFragment();
    for (let i = 1; i <= pdfRef.numPages; i++) {
      if (gen !== renderGen) return;
      const page = await pdfRef.getPage(i);
      const scale = 1.2;
      const vp = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      canvas.width = vp.width;
      canvas.height = vp.height;
      await page.render({ canvasContext: ctx, viewport: vp }).promise;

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
    }
    viewport.appendChild(frag);
    runSearch();
  }

  async function extractAllText() {
    extracted = "";
    if (!pdfRef) return;
    for (let i = 1; i <= pdfRef.numPages; i++) {
      const page = await pdfRef.getPage(i);
      const tc = await page.getTextContent();
      const text = tc.items.map((it) => ("str" in it ? it.str : "")).join(" ");
      extracted += `\n--- Page ${i} ---\n${text}`;
    }
  }

  const onFileChange = async () => {
    const f = fileInp.files?.[0];
    if (!f) return;
    viewport.innerHTML = "";
    if (!isBody) viewport.appendChild(pager);
    liveCanvas = null;
    extracted = "";
    if (meta) meta.textContent = "";
    pageIndex = 0;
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
    if (meta) meta.textContent = `${pdfRef.numPages} page${pdfRef.numPages === 1 ? "" : "s"}`;

    await extractAllText();
    if (isBody) {
      await renderScrollAllPages();
    } else {
      await renderEmbeddedPage();
    }
    runSearch();
  };

  const runSearch = () => {
    const needle = searchInp.value.trim().toLowerCase();
    if (!isBody) {
      if (!needle || !pdfRef) return;
      for (let i = 0; i < pdfRef.numPages; i++) {
        const n = i + 1;
        const block = extracted.split(`--- Page ${n} ---`)[1]?.split("--- Page")[0] || "";
        if (block.toLowerCase().includes(needle)) {
          pageIndex = i;
          void renderEmbeddedPage();
          return;
        }
      }
      return;
    }
    viewport.querySelectorAll(".pdf-page-wrap").forEach((el) => {
      el.classList.remove("pdf-page-wrap--hit");
      if (!needle) return;
      const n = el.dataset.page;
      const block = extracted.split(`--- Page ${n} ---`)[1]?.split("--- Page")[0] || "";
      if (block.toLowerCase().includes(needle)) {
        el.classList.add("pdf-page-wrap--hit");
      }
    });
  };

  function goToPage(i) {
    if (!pdfRef) return;
    pageIndex = Math.max(0, Math.min(pdfRef.numPages - 1, i));
    void renderEmbeddedPage();
  }

  btnPrev.addEventListener("click", () => goToPage(pageIndex - 1));
  btnNext.addEventListener("click", () => goToPage(pageIndex + 1));
  pageInp.addEventListener("change", () => {
    const v = parseInt(pageInp.value, 10);
    if (!Number.isNaN(v)) goToPage(v - 1);
    else syncPager();
  });

  let resizeObs = null;
  if (!isBody) {
    resizeObs = new ResizeObserver(() => {
      if (pdfRef) void renderEmbeddedPage();
    });
    resizeObs.observe(root);
  }

  const onFileChangeWrapper = () => void onFileChange().catch((e) => console.error(e));

  fileInp.addEventListener("change", onFileChangeWrapper);
  searchInp.addEventListener("input", runSearch);

  return () => {
    renderGen++;
    resizeObs?.disconnect();
    fileInp.removeEventListener("change", onFileChangeWrapper);
    searchInp.removeEventListener("input", runSearch);
    if (pdfRef) {
      pdfRef.destroy().catch(() => {});
      pdfRef = null;
    }
    if (!useChromeless) {
      root.replaceChildren();
      root.className = "";
    } else {
      viewport.innerHTML = "";
      if (!isBody) viewport.appendChild(pager);
      liveCanvas = null;
    }
  };
}

function pagerBtn(label) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "preview-pager-btn";
  b.textContent = label;
  return b;
}
