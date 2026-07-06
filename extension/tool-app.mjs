/**
 * Full tool shell: maps every pdf_features_spec id to a runnable flow (local-only; no cloud AI).
 * Some flows are “best effort” in-browser (layout fidelity ≠ desktop Acrobat).
 */
import * as PdfJs from "./lib/pdfjs.mjs";
import { encryptPDF } from "./lib/pdf-encrypt-lite.mjs";
import { mountPdfReaderUi } from "./lib/pdf-reader-ui.mjs";
import { mountPaginatedPdfPreview } from "./lib/preview-paginated.mjs";
import {
  setupAnnotatorPdfTool,
  setupCropPdfTool,
  setupDeletePdfTool,
  setupEditPdfTool,
  setupExtractPdfTool,
  setupOrganizePdfTool,
} from "./lib/interactive-pdf-tools.mjs";

function getToolIdFromLocation() {
  const raw = location.hash.replace(/^#\/?/, "").trim();
  if (raw) {
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return new URLSearchParams(location.search).get("id") || "";
}

function pl() {
  const p = window.PDFLib;
  if (!p) throw new Error("PDFLib not loaded");
  return p;
}

const $ = (id) => {
  const el = document.getElementById(id);
  if (!el) throw new Error("#" + id);
  return el;
};

function uint8ToBase64(u8) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < u8.length; i += chunk) {
    binary += String.fromCharCode.apply(null, Array.from(u8.subarray(i, i + chunk)));
  }
  return btoa(binary);
}

function downloadBlob(bytes, name, mime = "application/octet-stream") {
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes], { type: mime });
  const u = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = u;
  a.download = name;
  a.click();
  URL.revokeObjectURL(u);
}

function parsePageList(spec) {
  const set = new Set();
  String(spec)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .forEach((part) => {
      if (part.includes("-")) {
        const [a, b] = part.split("-").map((x) => parseInt(x, 10));
        if (Number.isNaN(a) || Number.isNaN(b)) return;
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        for (let i = lo; i <= hi; i++) set.add(i);
      } else {
        const n = parseInt(part, 10);
        if (!Number.isNaN(n)) set.add(n);
      }
    });
  return [...set].filter((n) => n >= 1).sort((a, b) => a - b);
}

function parseOrder(spec, pageCount) {
  const parts = String(spec)
    .split(",")
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => !Number.isNaN(n));
  if (parts.length !== pageCount) {
    throw new Error(`Enter exactly ${pageCount} page numbers in new order.`);
  }
  if (new Set(parts).size !== pageCount) throw new Error("Duplicate page.");
  for (const n of parts) {
    if (n < 1 || n > pageCount) throw new Error(`Page ${n} out of range.`);
  }
  return parts.map((n) => n - 1);
}

/** Per-page rotation: lines "3:90" or "1-3:180" */
function parsePerPageRotate(spec, pageCount) {
  const map = new Map();
  for (const line of String(spec).split(/[\n;]+/).map((s) => s.trim()).filter(Boolean)) {
    const m = line.match(/^([\d\-,]+):(\d+)$/);
    if (!m) throw new Error(`Bad line "${line}" (use e.g. 1-3:90 or 5:270).`);
    const pages = parsePageList(m[1].replace(/-/g, "-"));
    const ang = parseInt(m[2], 10);
    for (const p1 of pages) {
      if (p1 > pageCount) throw new Error(`Page ${p1} out of range.`);
      map.set(p1 - 1, (map.get(p1 - 1) || 0) + ang);
    }
  }
  return map;
}

function rtfToPlain(rtf) {
  return rtf
    .replace(/\r\n/g, "\n")
    .replace(/\{[^}]*\}/g, " ")
    .replace(/\\'([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\[a-z]+\d* ?/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function odtToText(file) {
  const JSZip = window.JSZip;
  if (!JSZip) throw new Error("JSZip not loaded");
  const z = await JSZip.loadAsync(await file.arrayBuffer());
  const xml = await z.file("content.xml")?.async("string");
  if (!xml) throw new Error("Invalid ODT (no content.xml).");
  const doc = new DOMParser().parseFromString(xml, "text/xml");
  return doc.documentElement.textContent || "";
}

async function pptxToText(file) {
  const JSZip = window.JSZip;
  if (!JSZip) throw new Error("JSZip not loaded — reload the tool page.");
  const z = await JSZip.loadAsync(await file.arrayBuffer());
  const paths = Object.keys(z.files).filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p));
  paths.sort();
  const chunks = [];
  for (const p of paths) {
    const xml = await z.file(p).async("string");
    const doc = new DOMParser().parseFromString(xml, "text/xml");
    chunks.push(doc.documentElement.textContent || "");
  }
  return chunks.join("\n\n---\n\n").trim();
}

async function textToPdfDoc(text) {
  const { PDFDocument, StandardFonts, rgb } = pl();
  const out = await PDFDocument.create();
  let page = out.addPage();
  const font = await out.embedFont(StandardFonts.Helvetica);
  const { width, height } = page.getSize();
  const size = 11;
  const margin = 48;
  const lh = size * 1.2;
  let y = height - margin;
  const maxW = width - margin * 2;
  const lines = String(text).split(/\r?\n/).flatMap((line) => {
    const words = line.split(/\s+/);
    const rows = [];
    let cur = "";
    for (const w of words) {
      const test = cur ? cur + " " + w : w;
      if (font.widthOfTextAtSize(test, size) <= maxW) cur = test;
      else {
        if (cur) rows.push(cur);
        cur = w;
      }
    }
    if (cur) rows.push(cur);
    return rows.length ? rows : [""];
  });
  for (const line of lines) {
    if (y < margin) {
      page = out.addPage();
      y = page.getSize().height - margin;
    }
    page.drawText(line, { x: margin, y, size, font, color: rgb(0, 0, 0) });
    y -= lh;
  }
  return out;
}

function formFactory($title, $subtitle, $note, $form, $go) {
  function showNote(html) {
    $note.classList.remove("hidden");
    $note.innerHTML = html;
  }
  function hideNote() {
    $note.classList.add("hidden");
    $note.innerHTML = "";
  }
  function addFileRow(label, accept, multiple, name) {
    const w = document.createElement("div");
    w.className = "row";
    w.innerHTML = `<label>${label}</label><input type="file" name="${name}" accept="${accept}" ${multiple ? "multiple" : ""} />`;
    $form.appendChild(w);
  }
  function addTextRow(label, name, placeholder, type = "text") {
    const w = document.createElement("div");
    w.className = "row";
    w.innerHTML = `<label>${label}</label><input type="${type}" name="${name}" placeholder="${placeholder}" />`;
    $form.appendChild(w);
  }
  function addSelectRow(label, name, options) {
    const w = document.createElement("div");
    w.className = "row";
    const opts = options.map((o) => `<option value="${o.value}">${o.label}</option>`).join("");
    w.innerHTML = `<label>${label}</label><select name="${name}">${opts}</select>`;
    $form.appendChild(w);
  }
  function addTextAreaRow(label, name, placeholder) {
    const w = document.createElement("div");
    w.className = "row";
    w.innerHTML = `<label>${label}</label><textarea name="${name}" placeholder="${placeholder}"></textarea>`;
    $form.appendChild(w);
  }
  function getInput(name) {
    const el = $form.querySelector(`[name="${name}"]`);
    if (!el) throw new Error("Missing control " + name);
    return el;
  }
  return { showNote, hideNote, addFileRow, addTextRow, addSelectRow, addTextAreaRow, getInput };
}

function boot() {
  const $title = $("title");
  const $subtitle = $("subtitle");
  const $note = $("note");
  const $form = $("form");
  const $go = $("go");
  const $status = $("status");
  const $previewHost = /** @type {HTMLElement | null} */ (document.getElementById("previewHost"));
  const ui = formFactory($title, $subtitle, $note, $form, $go);

  let mergePdfController = null;
  let splitPdfController = null;
  let pdfReaderTeardown = null;
  /** @type {{ run: () => Promise<unknown>; teardown?: () => void } | null} */
  let pageToolController = null;
  const INTERACTIVE_PAGE_TOOLS = new Set([
    "delete-pdf-pages",
    "extract-pdf-pages",
    "organize-pdf",
    "edit-pdf",
    "crop-pdf",
    "pdf-annotator",
  ]);
  /** @type {ReturnType<typeof mountPaginatedPdfPreview> | null} */
  let paginatedPreviewController = null;
  /** Bumps when previews should cancel in-flight renders */
  let previewRenderGen = 0;

  function clearPaginatedPreview() {
    paginatedPreviewController?.destroy();
    paginatedPreviewController = null;
  }
  /** Current tool id for delegated file preview */
  let currentToolForPreview = "";

  function showPreviewWelcome() {
    if (!$previewHost) return;
    previewRenderGen++;
    clearPaginatedPreview();
    $previewHost.classList.remove("scrollbar-frost", "overflow-y-auto", "p-4", "sm:p-5");
    $previewHost.innerHTML = "";
    const box = document.createElement("div");
    box.className = "preview-welcome";
    box.innerHTML =
      '<p class="preview-welcome-title">No preview yet</p><p class="preview-welcome-hint">Choose a tool on the left, then open a file where the tool allows. The right column shows your document and updates as you work.</p>';
    $previewHost.appendChild(box);
  }

  function showPreviewMessage(title, body) {
    if (!$previewHost) return;
    previewRenderGen++;
    clearPaginatedPreview();
    $previewHost.classList.remove("scrollbar-frost", "overflow-y-auto", "p-4", "sm:p-5");
    $previewHost.innerHTML = "";
    const box = document.createElement("div");
    box.className = "preview-welcome";
    const t = document.createElement("p");
    t.className = "preview-welcome-title";
    t.textContent = title;
    const p = document.createElement("p");
    p.className = "preview-welcome-hint";
    p.textContent = body;
    box.appendChild(t);
    box.appendChild(p);
    $previewHost.appendChild(box);
  }

  /** Full-screen PDF preview dialog (blurred backdrop). */
  let pdfToolkitPreviewDialog = /** @type {HTMLDialogElement | null} */ (null);

  function ensurePdfPreviewShell(titleText) {
    if (!pdfToolkitPreviewDialog) {
      pdfToolkitPreviewDialog = document.createElement("dialog");
      pdfToolkitPreviewDialog.className =
        "pdf-toolkit-preview-dialog rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl dark:border-white/10 dark:bg-void max-w-[min(96vw,920px)] w-full";
      document.body.appendChild(pdfToolkitPreviewDialog);
    }
    const dlg = pdfToolkitPreviewDialog;
    dlg.innerHTML = "";
    const shell = document.createElement("div");
    shell.className = "flex max-h-[90vh] flex-col";
    const bar = document.createElement("div");
    bar.className =
      "flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-white/10";
    const t = document.createElement("p");
    t.className = "text-sm font-semibold text-slate-800 dark:text-white/90";
    t.textContent = titleText;
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "merge-pdf-add shrink-0";
    closeBtn.textContent = "Close";
    closeBtn.onclick = () => dlg.close();
    bar.appendChild(t);
    bar.appendChild(closeBtn);
    const scroll = document.createElement("div");
    scroll.className = "scrollbar-frost max-h-[min(82vh,860px)] overflow-y-auto px-4 py-3";
    shell.appendChild(bar);
    shell.appendChild(scroll);
    dlg.appendChild(shell);
    return { dlg, scroll };
  }

  /**
   * @param {string} title
   * @param {(scroll: HTMLElement) => void | Promise<void>} renderBody
   */
  async function openPreviewModal(title, renderBody) {
    const { dlg, scroll } = ensurePdfPreviewShell(title);
    await renderBody(scroll);
    dlg.showModal();
  }

  async function openPdfPreviewModal(bytes, title = "Document preview") {
    if (!bytes?.length) throw new Error("Nothing to preview.");
    await openPreviewModal(title, async (scroll) => {
      const n = await PdfJs.getPdfPageCount(bytes);
      const cap = Math.min(n, 48);
      const meta = document.createElement("p");
      meta.className = "mb-3 text-xs font-medium text-slate-500 dark:text-white/45";
      meta.textContent =
        n > cap ? `${n} pages total — showing first ${cap} in this preview.` : `${n} page${n === 1 ? "" : "s"}.`;
      scroll.appendChild(meta);
      const stack = document.createElement("div");
      stack.className = "preview-pages-stack";
      scroll.appendChild(stack);
      for (let i = 1; i <= cap; i++) {
        const wrap = document.createElement("div");
        wrap.className = "preview-page-frame";
        const capEl = document.createElement("div");
        capEl.className = "preview-page-frame-cap";
        capEl.textContent = `Page ${i} of ${n}`;
        const cv = document.createElement("canvas");
        cv.className = "block max-w-full";
        wrap.appendChild(capEl);
        wrap.appendChild(cv);
        stack.appendChild(wrap);
        await drawPdfPageThumb(bytes, i, cv, 0.52, 760).catch(() => {});
      }
    });
  }

  /**
   * @param {Uint8Array | null} pdfBytes
   * @param {number[][]} sections
   * @param {number} poolCount
   */
  async function openSplitPartsPreviewModal(pdfBytes, sections, poolCount) {
    if (!pdfBytes) throw new Error("Pick a PDF first.");
    await openPreviewModal("Split result (preview)", async (scroll) => {
      if (poolCount > 0) {
        const warn = document.createElement("p");
        warn.className =
          "mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100";
        warn.textContent = `${poolCount} page(s) still in “All pages”. Assign every page to finish the split; thumbnails below show current parts only.`;
        scroll.appendChild(warn);
      }
      const nonEmpty = sections.map((s, i) => ({ i, pages: s })).filter((x) => x.pages.length);
      if (!nonEmpty.length) {
        const p = document.createElement("p");
        p.className = "text-sm text-slate-500 dark:text-white/45";
        p.textContent = "Drag pages from the pool into Part 1, Part 2, … to see previews here.";
        scroll.appendChild(p);
        return;
      }
      for (const { i: si, pages } of nonEmpty) {
        const h = document.createElement("div");
        h.className = "preview-panel-subtitle mt-4 first:mt-0";
        h.textContent = `Part ${si + 1} (${pages.length} page${pages.length === 1 ? "" : "s"})`;
        scroll.appendChild(h);
        const row = document.createElement("div");
        row.className = "preview-merge-strip mb-4 flex-wrap";
        scroll.appendChild(row);
        for (const pnum of pages) {
          const wrap = document.createElement("div");
          wrap.className = "merge-pdf-thumb";
          wrap.style.cursor = "default";
          const cap = document.createElement("div");
          cap.className = "merge-pdf-thumb-cap";
          cap.textContent = `Page ${pnum}`;
          const cv = document.createElement("canvas");
          cv.className = "merge-pdf-thumb-canvas";
          wrap.appendChild(cap);
          wrap.appendChild(cv);
          row.appendChild(wrap);
          await drawPdfPageThumb(pdfBytes, pnum, cv, 0.28, 160).catch(() => {});
        }
      }
    });
  }

  /**
   * @param {HTMLCanvasElement} canvas
   * @param {number} maxCssW
   */
  async function drawPdfPageThumb(bytes, pageNum1, canvas, scale, maxCssW) {
    const blob = await PdfJs.renderPageToJpegBlob(bytes, pageNum1, scale, 0.86);
    const bm = await createImageBitmap(blob);
    let w = bm.width;
    let h = bm.height;
    if (w > maxCssW) {
      h = Math.round(h * (maxCssW / w));
      w = maxCssW;
    }
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d")?.drawImage(bm, 0, 0, w, h);
    bm.close();
  }

  /**
   * Full-panel paginated PDF preview in the live preview column.
   * @param {Uint8Array} bytes
   * @param {number[]} pagesOneBasedInOrder
   * @param {{ title?: string; docPageCount?: number }=} meta
   */
  async function renderPreviewPdfPagesPaginated(bytes, pagesOneBasedInOrder, meta = {}) {
    if (!$previewHost) return;
    const token = ++previewRenderGen;
    clearPaginatedPreview();
    $previewHost.classList.remove("scrollbar-frost", "overflow-y-auto", "p-4", "sm:p-5");
    $previewHost.innerHTML = "";
    const nDoc = meta.docPageCount ?? (await PdfJs.getPdfPageCount(bytes));
    if (token !== previewRenderGen) return;
    const list = pagesOneBasedInOrder.length
      ? pagesOneBasedInOrder.filter((p) => p >= 1 && p <= nDoc)
      : Array.from({ length: nDoc }, (_, i) => i + 1);
    paginatedPreviewController = mountPaginatedPdfPreview($previewHost, {
      bytes,
      pages: list,
      docPageCount: nDoc,
      isStale: () => token !== previewRenderGen,
    });
  }

  /**
   * @param {Uint8Array} bytes
   * @param {{ title?: string; maxPages?: number; scale?: number }=} opts
   */
  async function renderPreviewPdfPages(bytes, opts = {}) {
    const n = await PdfJs.getPdfPageCount(bytes);
    await renderPreviewPdfPagesPaginated(
      bytes,
      Array.from({ length: n }, (_, i) => i + 1),
      { docPageCount: n },
    );
  }

  /**
   * Preview an explicit ordered list of 1-based page numbers (delete/extract/organize helpers).
   * @param {Uint8Array} bytes
   * @param {number[]} pagesOneBasedInOrder
   * @param {{ title?: string; totalPages?: number }=} meta
   */
  async function renderPreviewPdfPagesSubset(bytes, pagesOneBasedInOrder, meta = {}) {
    const nDoc = meta.totalPages ?? (await PdfJs.getPdfPageCount(bytes));
    await renderPreviewPdfPagesPaginated(bytes, pagesOneBasedInOrder, {
      docPageCount: nDoc,
    });
  }

  /** @param {File[]} files */
  async function renderPreviewImageFiles(files) {
    if (!$previewHost) return;
    const token = ++previewRenderGen;
    clearPaginatedPreview();
    $previewHost.innerHTML = "";
    $previewHost.classList.add("scrollbar-frost", "overflow-y-auto", "p-4", "sm:p-5");
    const head = document.createElement("div");
    head.className = "preview-panel-subtitle";
    head.textContent = `Images · ${files.length} file(s)`;
    $previewHost.appendChild(head);
    const useGrid = files.length > 8;
    const strip = document.createElement("div");
    strip.className = useGrid ? "preview-pages-grid preview-pages-grid--dense" : "preview-pages-strip";
    $previewHost.appendChild(strip);
    const slice = files.slice(0, useGrid ? 48 : 24);
    for (const f of slice) {
      if (token !== previewRenderGen) return;
      if (!f.type.startsWith("image/")) continue;
      const url = URL.createObjectURL(f);
      const wrap = document.createElement("div");
      wrap.className =
        useGrid ? "preview-page-frame preview-page-frame--compact max-w-full" : "preview-page-frame max-w-[220px]";
      const capEl = document.createElement("div");
      capEl.className = "preview-page-frame-cap truncate";
      capEl.textContent = f.name;
      const img = document.createElement("img");
      img.src = url;
      img.alt = f.name;
      img.className = useGrid
        ? "mx-auto block max-h-32 w-full max-w-full object-contain sm:max-h-40"
        : "block max-h-48 w-full object-contain";
      img.onload = () => URL.revokeObjectURL(url);
      wrap.appendChild(capEl);
      wrap.appendChild(img);
      strip.appendChild(wrap);
    }
    if (files.length > slice.length && token === previewRenderGen) {
      const more = document.createElement("p");
      more.className = "mt-3 text-xs font-medium text-slate-500 dark:text-white/40";
      more.textContent = `Showing ${slice.length} of ${files.length} images in preview.`;
      $previewHost.appendChild(more);
    }
  }

  $form.addEventListener("change", async (e) => {
    const el = e.target;
    if (!(el instanceof HTMLInputElement) || el.type !== "file") return;
    const tid = currentToolForPreview;
    if (tid === "merge-pdf" || tid === "split-pdf" || tid === "pdf-reader" || INTERACTIVE_PAGE_TOOLS.has(tid)) return;

    const files = [...(el.files || [])];
    if (!files.length) return;

    const firstPdf = files.find((f) => f.name.toLowerCase().endsWith(".pdf"));
    const allImg =
      files.length && files.every((f) => f.type.startsWith("image/") || /\.(jpe?g|png|webp|gif)$/i.test(f.name));

    try {
      if (firstPdf && (el.accept?.includes("pdf") || el.name === "pdf" || files.length === 1)) {
        const bytes = new Uint8Array(await firstPdf.arrayBuffer());
        await renderPreviewPdfPages(bytes, { title: firstPdf.name });
      } else if (allImg || el.accept?.includes("image")) {
        await renderPreviewImageFiles(files);
      } else if (firstPdf) {
        const bytes = new Uint8Array(await firstPdf.arrayBuffer());
        await renderPreviewPdfPages(bytes, { title: firstPdf.name });
      } else {
        showPreviewMessage(
          "Preview limited",
          `${files[0].name}: choose Run to process. Thumbnails show for PDF and image inputs.`,
        );
      }
    } catch {
      showPreviewMessage("Preview", "Could not render preview for this selection.");
    }
  });

  async function primePreviewFromFormIfPdf() {
    if (INTERACTIVE_PAGE_TOOLS.has(currentToolForPreview)) return;
    const inp = /** @type {HTMLInputElement | null} */ ($form.querySelector('input[type="file"][name="pdf"]'));
    const f = inp?.files?.[0];
    if (!f || !f.name.toLowerCase().endsWith(".pdf")) return;
    try {
      await renderPreviewPdfPages(new Uint8Array(await f.arrayBuffer()), { title: f.name });
    } catch {
      /* ignore */
    }
  }

  async function runMergePdfFromUi() {
    if (!mergePdfController) throw new Error("Merge UI not ready.");
    await mergePdfController.runMerge();
  }

  function setupMergePdfUi() {
    const row = document.createElement("div");
    row.className = "row merge-pdf-toolbar";
    const lbl = document.createElement("label");
    lbl.textContent = "Merge PDFs";
    const actions = document.createElement("div");
    actions.className = "merge-pdf-actions flex flex-wrap items-center gap-2";
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "merge-pdf-add";
    addBtn.title = "Add PDF files";
    addBtn.setAttribute("aria-label", "Add PDF files");
    addBtn.innerHTML =
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
    const previewMergedBtn = document.createElement("button");
    previewMergedBtn.type = "button";
    previewMergedBtn.className = "go";
    previewMergedBtn.textContent = "Preview PDF";
    previewMergedBtn.title = "Open merged result in a focused popup";
    const hint = document.createElement("span");
    hint.className = "merge-pdf-hint w-full sm:w-auto";
    hint.textContent = "Use + to add files. Drag page tiles below to reorder. Full-page preview with pagination is on the right.";
    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.className = "merge-pdf-file-input hidden";
    fileInput.accept = "application/pdf,.pdf";
    fileInput.multiple = true;
    actions.appendChild(addBtn);
    actions.appendChild(previewMergedBtn);
    actions.appendChild(hint);
    row.appendChild(lbl);
    row.appendChild(actions);
    row.appendChild(fileInput);
    $form.appendChild(row);

    const stripSection = document.createElement("div");
    stripSection.className = "merge-order-section";
    const stripLbl = document.createElement("label");
    stripLbl.textContent = "Page order (drag to reorder)";
    stripSection.appendChild(stripLbl);
    const stripHost = document.createElement("div");
    stripHost.className = "merge-pdf-strip merge-order-strip";
    stripSection.appendChild(stripHost);
    $form.appendChild(stripSection);

    /** @type {{ bytes: Uint8Array, name: string, pageCount: number }[]} */
    const sources = [];
    /** @type {{ si: number, pi: number }[]} */
    let order = [];
    let stripGen = 0;
    let mergePreviewIndex = 0;

    addBtn.addEventListener("click", () => fileInput.click());
    previewMergedBtn.addEventListener("click", async () => {
      try {
        const bytes = await buildMergePdfBytes();
        await openPdfPreviewModal(bytes, "Merged PDF (preview)");
      } catch (e) {
        $status.textContent = "Error: " + (e instanceof Error ? e.message : String(e));
      }
    });
    fileInput.addEventListener("change", async () => {
      const files = [...fileInput.files];
      fileInput.value = "";
      await addFiles(files);
    });

    async function addFiles(files) {
      const pdfFiles = files.filter((f) => f.name.toLowerCase().endsWith(".pdf"));
      if (!pdfFiles.length && files.length) {
        $status.textContent = "Only PDF files are added.";
        return;
      }
      for (const f of pdfFiles) {
        const bytes = new Uint8Array(await f.arrayBuffer());
        const n = await PdfJs.getPdfPageCount(bytes);
        const si = sources.length;
        sources.push({ bytes, name: f.name, pageCount: n });
        for (let pi = 0; pi < n; pi++) {
          order.push({ si, pi });
        }
      }
      await renderStrip();
      $status.textContent = "";
    }

    async function renderThumb(bytes, pageNum1, canvas) {
      const blob = await PdfJs.renderPageToJpegBlob(bytes, pageNum1, 0.2, 0.82);
      const bm = await createImageBitmap(blob);
      const maxW = 112;
      const w = Math.min(maxW, bm.width);
      const h = Math.round(w * (bm.height / bm.width));
      canvas.width = w;
      canvas.height = h;
      canvas.getContext("2d")?.drawImage(bm, 0, 0, w, h);
      bm.close();
    }

    async function buildMergePdfBytes() {
      if (sources.length === 0) throw new Error("Add at least one PDF with +.");
      if (order.length === 0) throw new Error("No pages to merge.");
      const { PDFDocument } = pl();
      const docs = await Promise.all(sources.map((s) => PDFDocument.load(s.bytes)));
      const out = await PDFDocument.create();
      for (const { si, pi } of order) {
        const [p] = await out.copyPages(docs[si], [pi]);
        out.addPage(p);
      }
      return new Uint8Array(await out.save());
    }

    async function renderStrip() {
      const myGen = ++stripGen;
      stripHost.innerHTML = "";

      if (order.length === 0) {
        stripHost.innerHTML = '<p class="merge-pdf-empty">Tap + to add PDFs. Drag tiles here to set merge order.</p>';
        renderMergePaginatedPreview(myGen);
        return;
      }

      const tasks = [];
      for (let idx = 0; idx < order.length; idx++) {
        if (myGen !== stripGen) return;
        const { si, pi } = order[idx];
        const wrap = document.createElement("div");
        wrap.className = "merge-pdf-thumb";
        wrap.draggable = true;
        wrap.dataset.orderIndex = String(idx);
        const cap = document.createElement("div");
        cap.className = "merge-pdf-thumb-cap";
        cap.textContent = `${sources[si].name.replace(/\.pdf$/i, "")} · ${pi + 1}`;
        cap.title = `${sources[si].name} — page ${pi + 1} of ${sources[si].pageCount}`;
        const cv = document.createElement("canvas");
        cv.className = "merge-pdf-thumb-canvas";
        wrap.appendChild(cap);
        wrap.appendChild(cv);
        stripHost.appendChild(wrap);
        tasks.push(
          renderThumb(sources[si].bytes, pi + 1, cv).catch(() => {
            const ctx = cv.getContext("2d");
            cv.width = 92;
            cv.height = 40;
            if (ctx) {
              ctx.fillStyle = "#666";
              ctx.font = "12px system-ui";
              ctx.fillText("Preview failed", 4, 24);
            }
          }),
        );
      }
      await Promise.all(tasks);
      if (myGen !== stripGen) return;
      wireDragDrop(stripHost, myGen);
      renderMergePaginatedPreview(myGen);
    }

    function renderMergePaginatedPreview(stripGenAtCall) {
      if (!$previewHost) return;
      const token = ++previewRenderGen;
      clearPaginatedPreview();
      $previewHost.classList.remove("scrollbar-frost", "overflow-y-auto", "p-4", "sm:p-5");

      if (!order.length) {
        $previewHost.innerHTML = "";
        const box = document.createElement("div");
        box.className = "preview-welcome";
        box.innerHTML =
          '<p class="preview-welcome-title">No preview yet</p><p class="preview-welcome-hint">Add PDFs with + on the left. Each merged page appears here full-size — use pagination below to browse.</p>';
        $previewHost.appendChild(box);
        return;
      }

      mergePreviewIndex = Math.min(mergePreviewIndex, order.length - 1);
      const pageRefs = order.map(({ si, pi }, idx) => ({
        bytes: sources[si].bytes,
        pageNum: pi + 1,
        label: `Output #${idx + 1} · ${sources[si].name.replace(/\.pdf$/i, "")} p.${pi + 1}`,
      }));

      paginatedPreviewController = mountPaginatedPdfPreview($previewHost, {
        pageRefs,
        isStale: () => token !== previewRenderGen || stripGenAtCall !== stripGen,
      });
      paginatedPreviewController.goTo(mergePreviewIndex);
    }

    function wireDragDrop(container, gen) {
      container.querySelectorAll(".merge-pdf-thumb").forEach((el) => {
        el.addEventListener("dragstart", (e) => {
          const from = parseInt(el.dataset.orderIndex, 10);
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", String(from));
          el.classList.add("merge-pdf-thumb--dragging");
        });
        el.addEventListener("dragend", () => {
          el.classList.remove("merge-pdf-thumb--dragging");
          container.querySelectorAll(".merge-pdf-thumb--over").forEach((n) => n.classList.remove("merge-pdf-thumb--over"));
        });
        el.addEventListener("dragenter", (e) => {
          e.preventDefault();
          el.classList.add("merge-pdf-thumb--over");
        });
        el.addEventListener("dragleave", () => {
          el.classList.remove("merge-pdf-thumb--over");
        });
        el.addEventListener("dragover", (e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
        });
        el.addEventListener("drop", (e) => {
          e.preventDefault();
          el.classList.remove("merge-pdf-thumb--over");
          if (gen !== stripGen) return;
          const from = parseInt(e.dataTransfer.getData("text/plain"), 10);
          const to = parseInt(el.dataset.orderIndex, 10);
          if (Number.isNaN(from) || Number.isNaN(to) || from === to) return;
          mergePreviewIndex = to;
          const [item] = order.splice(from, 1);
          order.splice(to, 0, item);
          void renderStrip();
        });
      });
    }

    void renderStrip();

    return {
      async runMerge() {
        const bytes = await buildMergePdfBytes();
        $status.textContent = "";
        downloadBlob(bytes, "merged.pdf", "application/pdf");
      },
    };
  }

  function setupSplitPdfUi() {
    const wrap = document.createElement("div");
    wrap.className = "split-pdf-ui";

    const fileRow = document.createElement("div");
    fileRow.className = "row split-pdf-toolbar";
    fileRow.innerHTML = `<label>PDF to split</label><input type="file" name="splitpdf" accept="application/pdf,.pdf" />`;
    const fileInput = /** @type {HTMLInputElement} */ (fileRow.querySelector('input[name="splitpdf"]'));
    wrap.appendChild(fileRow);

    const head = document.createElement("div");
    head.className = "split-pdf-head";
    const addSectionBtn = document.createElement("button");
    addSectionBtn.type = "button";
    addSectionBtn.className = "split-pdf-add-section";
    addSectionBtn.textContent = "+ Add part";
    addSectionBtn.title = "Add another output PDF (split part)";
    addSectionBtn.setAttribute("aria-label", "Add split part");
    const previewSplitBtn = document.createElement("button");
    previewSplitBtn.type = "button";
    previewSplitBtn.className = "go";
    previewSplitBtn.textContent = "Preview split";
    previewSplitBtn.title = "Popup with Part 1, Part 2, … thumbnails";
    const hint = document.createElement("span");
    hint.className = "split-pdf-hint-inline";
    hint.textContent =
      "Each part becomes one downloaded PDF. Drag thumbnails from “All pages” into the parts above; order inside a part is kept.";
    head.appendChild(addSectionBtn);
    head.appendChild(previewSplitBtn);
    head.appendChild(hint);
    wrap.appendChild(head);

    const sectionsEl = document.createElement("div");
    sectionsEl.className = "split-pdf-sections";
    wrap.appendChild(sectionsEl);

    const poolWrap = document.createElement("div");
    poolWrap.className = "split-pdf-pool";
    const poolLbl = document.createElement("span");
    poolLbl.className = "split-pdf-pool-label";
    poolLbl.textContent = "All pages";
    const poolStrip = document.createElement("div");
    poolStrip.className = "merge-pdf-strip";
    poolWrap.appendChild(poolLbl);
    poolWrap.appendChild(poolStrip);
    wrap.appendChild(poolWrap);

    $form.appendChild(wrap);

    const SPLIT_DND = "application/x-pdf-toolkit-split";

    /** @type {Uint8Array | null} */
    let pdfBytes = null;
    let pageCount = 0;
    /** @type {number[]} */
    let pool = [];
    /** @type {number[][]} */
    let sections = [[], []];
    let renderGen = 0;

    previewSplitBtn.addEventListener("click", async () => {
      try {
        await openSplitPartsPreviewModal(pdfBytes, sections, pool.length);
      } catch (e) {
        $status.textContent = "Error: " + (e instanceof Error ? e.message : String(e));
      }
    });

    /**
     * @param {{ type: 'pool'; i: number } | { type: 'sec'; si: number; i: number }} from
     * @param {{ type: 'pool'; i: number } | { type: 'sec'; si: number; i: number }} to
     */
    function movePage(from, to) {
      let page;
      if (from.type === "pool") {
        page = pool[from.i];
        if (page === undefined) return;
        pool.splice(from.i, 1);
      } else {
        page = sections[from.si][from.i];
        if (page === undefined) return;
        sections[from.si].splice(from.i, 1);
      }

      let insertAt = to.i;
      const sameStrip =
        from.type === to.type && (from.type === "pool" || (from.type === "sec" && from.si === to.si));
      if (sameStrip && from.i < to.i) insertAt--;

      if (to.type === "pool") {
        pool.splice(insertAt, 0, page);
      } else {
        if (!sections[to.si]) return;
        sections[to.si].splice(insertAt, 0, page);
      }
    }

    fileInput.addEventListener("change", async () => {
      const f = fileInput.files?.[0];
      if (!f) return;
      pdfBytes = new Uint8Array(await f.arrayBuffer());
      pageCount = await PdfJs.getPdfPageCount(pdfBytes);
      pool = Array.from({ length: pageCount }, (_, j) => j + 1);
      sections = [[], []];
      await renderAll();
      $status.textContent = "";
    });

    addSectionBtn.addEventListener("click", () => {
      sections.push([]);
      void renderAll();
    });

    function removeSection(si) {
      if (sections.length <= 2) return;
      pool.push(...sections[si]);
      sections.splice(si, 1);
      void renderAll();
    }

    async function renderThumb(pageNum1, canvas) {
      if (!pdfBytes) return;
      const blob = await PdfJs.renderPageToJpegBlob(pdfBytes, pageNum1, 0.2, 0.82);
      const bm = await createImageBitmap(blob);
      const maxW = 92;
      const w = Math.min(maxW, bm.width);
      const h = Math.round(w * (bm.height / bm.width));
      canvas.width = w;
      canvas.height = h;
      canvas.getContext("2d")?.drawImage(bm, 0, 0, w, h);
      bm.close();
    }

    /**
     * @param {number} page
     * @param {{ type: 'pool'; i: number } | { type: 'sec'; si: number; i: number }} loc
     */
    function makeThumb(page, loc) {
      const el = document.createElement("div");
      el.className = "merge-pdf-thumb";
      el.draggable = true;
      el.dataset.page = String(page);
      if (loc.type === "pool") {
        el.dataset.zone = "pool";
        el.dataset.idx = String(loc.i);
      } else {
        el.dataset.zone = "section";
        el.dataset.si = String(loc.si);
        el.dataset.idx = String(loc.i);
      }
      const cap = document.createElement("div");
      cap.className = "merge-pdf-thumb-cap";
      cap.textContent = `Page ${page}`;
      const cv = document.createElement("canvas");
      cv.className = "merge-pdf-thumb-canvas";
      el.appendChild(cap);
      el.appendChild(cv);
      return el;
    }

    async function syncSplitPreviewPanel(gen) {
      if (!$previewHost) return;
      const token = ++previewRenderGen;
      clearPaginatedPreview();
      $previewHost.classList.remove("scrollbar-frost", "overflow-y-auto", "p-4", "sm:p-5");

      if (!pdfBytes || !pageCount) {
        $previewHost.innerHTML = "";
        const box = document.createElement("div");
        box.className = "preview-welcome";
        box.innerHTML =
          '<p class="preview-welcome-title">No preview yet</p><p class="preview-welcome-hint">Choose a PDF on the left. Each page appears here full-size — use pagination to browse while you assign parts.</p>';
        $previewHost.appendChild(box);
        return;
      }

      paginatedPreviewController = mountPaginatedPdfPreview($previewHost, {
        bytes: pdfBytes,
        pages: Array.from({ length: pageCount }, (_, i) => i + 1),
        docPageCount: pageCount,
        isStale: () => token !== previewRenderGen || gen !== renderGen,
      });
    }

    async function renderAll() {
      const gen = ++renderGen;
      sectionsEl.innerHTML = "";

      for (let si = 0; si < sections.length; si++) {
        const box = document.createElement("div");
        box.className = "split-pdf-section";
        const headEl = document.createElement("div");
        headEl.className = "split-pdf-section-head";
        const title = document.createElement("span");
        title.textContent = `Part ${si + 1} · ${sections[si].length} pg`;
        headEl.appendChild(title);
        if (sections.length > 2) {
          const rm = document.createElement("button");
          rm.type = "button";
          rm.className = "split-pdf-section-remove";
          rm.textContent = "Remove";
          rm.setAttribute("aria-label", `Remove part ${si + 1} and return its pages to All pages`);
          rm.addEventListener("click", () => removeSection(si));
          headEl.appendChild(rm);
        }
        const body = document.createElement("div");
        body.className = "split-pdf-section-body";
        body.dataset.zone = "section";
        body.dataset.si = String(si);
        body.dataset.dropEmpty = "1";
        if (sections[si].length === 0) {
          const ph = document.createElement("p");
          ph.className = "split-pdf-section-empty-hint";
          ph.textContent = "Drop pages here";
          body.appendChild(ph);
        } else {
          for (let ii = 0; ii < sections[si].length; ii++) {
            const p = sections[si][ii];
            body.appendChild(makeThumb(p, { type: "sec", si, i: ii }));
          }
        }
        box.appendChild(headEl);
        box.appendChild(body);
        sectionsEl.appendChild(box);
      }

      poolStrip.innerHTML = "";
      if (!pageCount || !pdfBytes) {
        poolStrip.innerHTML = '<p class="merge-pdf-empty">Pick a PDF to load page previews.</p>';
      } else if (pool.length === 0) {
        poolStrip.innerHTML = '<p class="merge-pdf-empty">All pages are assigned to parts above.</p>';
      } else {
        for (let pi = 0; pi < pool.length; pi++) {
          const p = pool[pi];
          poolStrip.appendChild(makeThumb(p, { type: "pool", i: pi }));
        }
      }

      const tasks = [];
      sectionsEl.querySelectorAll(".merge-pdf-thumb").forEach((thumb) => {
        const cv = thumb.querySelector("canvas");
        const pg = parseInt(thumb.dataset.page || "0", 10);
        if (cv && pg) tasks.push(renderThumb(pg, cv).catch(() => {}));
      });
      poolStrip.querySelectorAll(".merge-pdf-thumb").forEach((thumb) => {
        const cv = thumb.querySelector("canvas");
        const pg = parseInt(thumb.dataset.page || "0", 10);
        if (cv && pg) tasks.push(renderThumb(pg, cv).catch(() => {}));
      });
      await Promise.all(tasks);
      if (gen !== renderGen) return;
      wireSplitDnD(gen);
      await syncSplitPreviewPanel(gen);
    }

    /**
     * @param {DragEvent} e
     * @returns {null | { type: 'pool'; i: number } | { type: 'sec'; si: number; i: number }}
     */
    function readFromPayload(e) {
      try {
        const raw = e.dataTransfer?.getData(SPLIT_DND) || e.dataTransfer?.getData("text/plain") || "";
        const o = JSON.parse(raw);
        if (o?.type === "pool" && Number.isInteger(o.i)) return { type: "pool", i: o.i };
        if (o?.type === "sec" && Number.isInteger(o.si) && Number.isInteger(o.i)) return { type: "sec", si: o.si, i: o.i };
      } catch {
        /* ignore */
      }
      return null;
    }

    function wireSplitDnD(gen) {
      const thumbs = [...$form.querySelectorAll(".split-pdf-ui .merge-pdf-thumb")];
      const bodies = [...$form.querySelectorAll(".split-pdf-section-body")];

      thumbs.forEach((el) => {
        el.addEventListener("dragstart", (e) => {
          const zone = el.dataset.zone;
          const idx = parseInt(el.dataset.idx || "-1", 10);
          const payload =
            zone === "pool"
              ? { type: "pool", i: idx }
              : { type: "sec", si: parseInt(el.dataset.si || "0", 10), i: idx };
          e.dataTransfer?.setData(SPLIT_DND, JSON.stringify(payload));
          e.dataTransfer?.setData("text/plain", JSON.stringify(payload));
          e.dataTransfer.effectAllowed = "move";
          el.classList.add("merge-pdf-thumb--dragging");
        });
        el.addEventListener("dragend", () => {
          el.classList.remove("merge-pdf-thumb--dragging");
          $form.querySelectorAll(".merge-pdf-thumb--over").forEach((n) => n.classList.remove("merge-pdf-thumb--over"));
          $form.querySelectorAll(".split-pdf-section--droptarget").forEach((n) => n.classList.remove("split-pdf-section--droptarget"));
        });
        el.addEventListener("dragenter", (e) => {
          e.preventDefault();
          el.classList.add("merge-pdf-thumb--over");
        });
        el.addEventListener("dragleave", () => {
          el.classList.remove("merge-pdf-thumb--over");
        });
        el.addEventListener("dragover", (e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
        });
        el.addEventListener("drop", (e) => {
          e.preventDefault();
          el.classList.remove("merge-pdf-thumb--over");
          if (gen !== renderGen) return;
          const from = readFromPayload(e);
          if (!from) return;
          const zone = el.dataset.zone;
          const to =
            zone === "pool"
              ? { type: "pool", i: parseInt(el.dataset.idx || "0", 10) }
              : { type: "sec", si: parseInt(el.dataset.si || "0", 10), i: parseInt(el.dataset.idx || "0", 10) };
          if (
            from.type === to.type &&
            (from.type === "pool"
              ? from.i === to.i
              : from.si === to.si && from.i === to.i)
          ) {
            return;
          }
          movePage(from, to);
          renderAll();
        });
      });

      bodies.forEach((body) => {
        body.addEventListener("dragenter", (e) => {
          e.preventDefault();
          body.classList.add("split-pdf-section--droptarget");
        });
        body.addEventListener("dragleave", (e) => {
          if (e.relatedTarget && body.contains(/** @type {Node} */ (e.relatedTarget))) return;
          body.classList.remove("split-pdf-section--droptarget");
        });
        body.addEventListener("dragover", (e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
        });
        body.addEventListener("drop", (e) => {
          e.preventDefault();
          body.classList.remove("split-pdf-section--droptarget");
          if (gen !== renderGen) return;
          const from = readFromPayload(e);
          if (!from) return;
          const target = /** @type {HTMLElement} */ (e.target);
          if (target.closest(".merge-pdf-thumb")) return;
          const si = parseInt(body.dataset.si || "0", 10);
          const to = { type: /** @type {"sec"} */ ("sec"), si, i: sections[si].length };
          movePage(from, to);
          void renderAll();
        });
      });
    }

    const onPoolStripOver = (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
    };
    poolStrip.addEventListener("dragenter", onPoolStripOver);
    poolStrip.addEventListener("dragover", onPoolStripOver);
    poolStrip.addEventListener("drop", (e) => {
      const t = e.target;
      if (t instanceof Element && t.closest(".merge-pdf-thumb")) return;
      e.preventDefault();
      const from = readFromPayload(e);
      if (!from) return;
      const to = { type: /** @type {"pool"} */ ("pool"), i: pool.length };
      movePage(from, to);
      void renderAll();
    });

    void renderAll();

    return {
      async runSplit() {
        const { PDFDocument } = pl();
        if (!pdfBytes || !pageCount) throw new Error("Pick a PDF first.");
        if (pool.length) {
          throw new Error(
            `Assign every page to a part (${pool.length} still in “All pages”). Drag thumbnails into Part 1, Part 2, …`,
          );
        }
        const nonEmpty = sections.map((s, i) => ({ i, pages: s })).filter((x) => x.pages.length);
        if (!nonEmpty.length) throw new Error('Add pages to at least one part (drag from “All pages”).');

        const src = await PDFDocument.load(pdfBytes);
        let built = 0;
        for (let sidx = 0; sidx < sections.length; sidx++) {
          const pages = sections[sidx];
          if (!pages.length) continue;
          built++;
          $status.textContent = `Building part ${built}…`;
          const out = await PDFDocument.create();
          const idx0 = pages.map((p) => p - 1);
          const copied = await out.copyPages(src, idx0);
          copied.forEach((p) => out.addPage(p));
          downloadBlob(await out.save(), `split-part-${sidx + 1}.pdf`, "application/pdf");
          await new Promise((r) => setTimeout(r, 80));
        }
        $status.textContent = "";
        return `Created ${nonEmpty.length} PDF(s) — check downloads.`;
      },
    };
  }

  async function runSplitPdfFromUi() {
    if (!splitPdfController) throw new Error("Split UI not ready.");
    return splitPdfController.runSplit();
  }

  async function buildRotatedPdfBytes() {
    const { PDFDocument, degrees } = pl();
    const file = ui.getInput("pdf").files[0];
    if (!file) throw new Error("Pick a PDF.");
    const mode = ui.getInput("rmode").value;
    const src = await PDFDocument.load(await file.arrayBuffer());
    const pages = src.getPages();
    if (mode === "all") {
      const angle = parseInt(ui.getInput("angle").value, 10);
      for (const page of pages) {
        const cur = page.getRotation().angle;
        page.setRotation(degrees(cur + angle));
      }
    } else {
      const map = parsePerPageRotate(ui.getInput("perpage").value, pages.length);
      pages.forEach((page, i) => {
        const add = map.get(i) || 0;
        if (!add) return;
        const cur = page.getRotation().angle;
        page.setRotation(degrees(cur + add));
      });
    }
    return new Uint8Array(await src.save());
  }

  async function runRotateAdv() {
    downloadBlob(await buildRotatedPdfBytes(), "rotated.pdf", "application/pdf");
  }

  /** Re-save via page copy: normalizes structure, often drops unused objects. */
  async function rebuildPdfBytes(bytes, useObjectStreams) {
    const { PDFDocument } = pl();
    const src = await PDFDocument.load(bytes);
    const out = await PDFDocument.create();
    const pages = await out.copyPages(src, src.getPageIndices());
    pages.forEach((p) => out.addPage(p));
    return out.save({ useObjectStreams });
  }

  /**
   * High compression: rasterize each page to JPEG and rebuild (smaller files; text becomes non-selectable images).
   */
  async function rasterCompressToPdfBytes(bytes, scale, jpegQuality) {
    const { PDFDocument } = pl();
    const pdfjs = await PdfJs.getPdfjs();
    const pdf = await pdfjs.getDocument({ data: PdfJs.copyPdfDataForPdfjs(bytes) }).promise;
    const n = pdf.numPages;
    const out = await PDFDocument.create();
    try {
      for (let i = 1; i <= n; i++) {
        $status.textContent = `Compressing (image pass) page ${i} / ${n}…`;
        const page = await pdf.getPage(i);
        const blob = await PdfJs.renderPdfJsPageToJpegBlob(page, scale, jpegQuality);
        const ab = await blob.arrayBuffer();
        const jpg = await out.embedJpg(ab);
        const pageOut = out.addPage([jpg.width, jpg.height]);
        pageOut.drawImage(jpg, { x: 0, y: 0, width: jpg.width, height: jpg.height });
      }
    } finally {
      await pdf.destroy();
      $status.textContent = "";
    }
    return out.save({ useObjectStreams: true });
  }

  async function runCompress() {
    const file = ui.getInput("pdf").files[0];
    if (!file) throw new Error("Pick a PDF.");
    const level = ui.getInput("lvl").value;
    const bytes = new Uint8Array(await file.arrayBuffer());
    let outBytes;
    if (level === "high") {
      ui.showNote(
        "<strong>High mode</strong> rebuilds each page as a JPEG image. File size drops most on scans and image-heavy PDFs; <strong>text is no longer selectable</strong>. Use Low/Medium to keep vector text."
      );
      outBytes = await rasterCompressToPdfBytes(bytes, 1.35, 0.72);
    } else if (level === "med") {
      ui.hideNote();
      outBytes = await rebuildPdfBytes(bytes, true);
    } else {
      ui.hideNote();
      outBytes = await rebuildPdfBytes(bytes, false);
    }
    downloadBlob(outBytes, "compressed.pdf", "application/pdf");
  }

  async function runWatermarkFull() {
    const { PDFDocument, StandardFonts, rgb, degrees } = pl();
    const file = ui.getInput("pdf").files[0];
    if (!file) throw new Error("Pick a PDF.");
    const src = await PDFDocument.load(await file.arrayBuffer());
    const text = ui.getInput("wtext").value.trim();
    const pos = ui.getInput("wpos").value;
    const opacity = parseFloat(ui.getInput("wopacity").value) || 0.35;
    const imgFile = ui.getInput("wimg").files[0];
    let embeddedImg = null;
    if (imgFile) {
      const buf = await imgFile.arrayBuffer();
      const name = imgFile.name.toLowerCase();
      if (name.endsWith(".png")) embeddedImg = await src.embedPng(buf);
      else embeddedImg = await src.embedJpg(buf);
    }
    const font = text
      ? await src.embedFont(StandardFonts.HelveticaBoldOblique)
      : null;
    for (const page of src.getPages()) {
      const { width, height } = page.getSize();
      if (embeddedImg) {
        const iw = embeddedImg.width * 0.25;
        const ih = embeddedImg.height * 0.25;
        let x = width / 2 - iw / 2,
          y = height / 2 - ih / 2;
        if (pos === "tl") {
          x = 24;
          y = height - ih - 24;
        }
        if (pos === "tr") {
          x = width - iw - 24;
          y = height - ih - 24;
        }
        if (pos === "bl") {
          x = 24;
          y = 24;
        }
        if (pos === "br") {
          x = width - iw - 24;
          y = 24;
        }
        page.drawImage(embeddedImg, { x, y, width: iw, height: ih, opacity });
      }
      if (text && font) {
        const size = 26;
        const w = font.widthOfTextAtSize(text, size);
        let x = width / 2 - w / 2,
          y = height / 2;
        if (pos === "tl") {
          x = 40;
          y = height - 60;
        }
        if (pos === "tr") {
          x = width - w - 40;
          y = height - 60;
        }
        if (pos === "bl") {
          x = 40;
          y = 40;
        }
        if (pos === "br") {
          x = width - w - 40;
          y = 40;
        }
        page.drawText(text, {
          x,
          y,
          size,
          font,
          color: rgb(0.75, 0.1, 0.1),
          opacity,
          rotate: degrees(-32),
        });
      }
    }
    downloadBlob(await src.save(), "watermarked.pdf", "application/pdf");
  }

  async function runNumberAdv() {
    const { PDFDocument, StandardFonts, rgb } = pl();
    const file = ui.getInput("pdf").files[0];
    if (!file) throw new Error("Pick a PDF.");
    const pos = ui.getInput("npos").value;
    const size = parseFloat(ui.getInput("nsize").value) || 10;
    const src = await PDFDocument.load(await file.arrayBuffer());
    const font = await src.embedFont(StandardFonts.Helvetica);
    src.getPages().forEach((page, i) => {
      const label = String(i + 1);
      const { width, height } = page.getSize();
      const tw = font.widthOfTextAtSize(label, size);
      let x = width / 2 - tw / 2,
        y = 22;
      if (pos.startsWith("top")) y = height - 28;
      if (pos.endsWith("left")) x = 40;
      if (pos.endsWith("right")) x = width - tw - 40;
      page.drawText(label, { x, y, size, font, color: rgb(0.1, 0.1, 0.1) });
    });
    downloadBlob(await src.save(), "numbered.pdf", "application/pdf");
  }

  async function runRedactBoxes() {
    const { PDFDocument, rgb } = pl();
    const file = ui.getInput("pdf").files[0];
    if (!file) throw new Error("Pick a PDF.");
    const src = await PDFDocument.load(await file.arrayBuffer());
    const rects = String(ui.getInput("rects").value)
      .split(/[\n;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const line of rects) {
      const m = line.match(/^(\d+):([\d.]+),([\d.]+),([\d.]+),([\d.]+)$/);
      if (!m) throw new Error(`Bad rect "${line}" — use page:left,bottom,width,height in PDF points.`);
      const p = parseInt(m[1], 10) - 1;
      const left = parseFloat(m[2]);
      const bottom = parseFloat(m[3]);
      const w = parseFloat(m[4]);
      const h = parseFloat(m[5]);
      const page = src.getPage(p);
      page.drawRectangle({ x: left, y: bottom, width: w, height: h, color: rgb(0, 0, 0), opacity: 1 });
    }
    ui.showNote(
      "<strong>Visual redaction only.</strong> This draws black rectangles; some viewers may still expose underlying text unless you rasterize server-side."
    );
    downloadBlob(await src.save(), "redacted-visual.pdf", "application/pdf");
  }

  async function runSignDraw() {
    const { PDFDocument } = pl();
    const pdfF = ui.getInput("pdf").files[0];
    if (!pdfF) throw new Error("Pick a PDF.");
    const c = ui.getInput("sigcanvas");
    const ctx = c.getContext("2d");
    const url = c.toDataURL("image/png");
    const pngBytes = Uint8Array.from(atob(url.split(",")[1]), (ch) => ch.charCodeAt(0));
    const src = await PDFDocument.load(await pdfF.arrayBuffer());
    const idx = parseInt(ui.getInput("sigpage").value, 10) || 1;
    const pages = src.getPages();
    if (idx < 1 || idx > pages.length) throw new Error("Invalid page.");
    const page = pages[idx - 1];
    const img = await src.embedPng(pngBytes);
    const { width, height } = page.getSize();
    const sw = Math.min(width * 0.35, img.width);
    const sh = (img.height / img.width) * sw;
    const x = parseFloat(ui.getInput("sigx").value) || width - sw - 40;
    const y = parseFloat(ui.getInput("sigy").value) || 40;
    page.drawImage(img, { x, y, width: sw, height: sh });
    downloadBlob(await src.save(), "signed-draw.pdf", "application/pdf");
  }

  async function runPdfToJpg() {
    const file = ui.getInput("pdf").files[0];
    if (!file) throw new Error("Pick a PDF.");
    const bytes = await file.arrayBuffer();
    const n = await PdfJs.getPdfPageCount(bytes);
    const which = ui.getInput("jpgsel").value;
    const scale = parseFloat(ui.getInput("jpgscale").value) || 2;
    const pages =
      which === "all"
        ? [...Array(n)].map((_, i) => i + 1)
        : parsePageList(ui.getInput("jpgpages").value).filter((p) => p <= n);
    for (const p of pages) {
      const blob = await PdfJs.renderPageToJpegBlob(bytes, p, scale, 0.92);
      downloadBlob(blob, `page-${p}.jpg`, "image/jpeg");
      await new Promise((r) => setTimeout(r, 80));
    }
  }

  async function runPdfToWord() {
    const { Document, Packer, Paragraph, TextRun } = window.DocxLib;
    if (!Document || !Packer) throw new Error("Word export library failed to load.");
    const file = ui.getInput("pdf").files[0];
    if (!file) throw new Error("Pick a PDF.");
    const txt = await PdfJs.extractTextFromPdfBytes(await file.arrayBuffer());
    const trimmed = txt.trim();
    if (!trimmed) {
      throw new Error(
        "No extractable text in this PDF — common for scanned documents. Use a PDF that already contains selectable text.",
      );
    }
    const paras = [];
    for (const block of trimmed.split(/\n\n+/)) {
      for (const line of block.split(/\n/)) {
        paras.push(new Paragraph({ children: [new TextRun(line || " ")] }));
      }
    }
    const doc = new Document({ sections: [{ children: paras.slice(0, 8000) }] });
    const blob = await Packer.toBlob(doc);
    downloadBlob(blob, "from-pdf.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  }

  async function runPdfToExcel() {
    const XLSX = window.XLSX;
    if (!XLSX) throw new Error("Excel library failed to load.");
    const file = ui.getInput("pdf").files[0];
    if (!file) throw new Error("Pick a PDF.");
    const txt = await PdfJs.extractTextFromPdfBytes(await file.arrayBuffer());
    if (!txt.trim()) {
      throw new Error(
        "No extractable text for Excel export — use a PDF with selectable text (not a pure scan).",
      );
    }
    const rows = txt.split(/\n/).map((l) => [l]);
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, "Text");
    const out = XLSX.write(wb, { bookType: "xlsx", type: "array" });
    downloadBlob(out, "from-pdf.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  }

  async function runPdfToPpt() {
    const PptxGenJS = window.PptxGenJS;
    if (!PptxGenJS) throw new Error("Presentation export library failed to load.");
    const file = ui.getInput("pdf").files[0];
    if (!file) throw new Error("Pick a PDF.");
    const txt = await PdfJs.extractTextFromPdfBytes(await file.arrayBuffer());
    if (!txt.trim()) throw new Error("No extractable text for slides — use a PDF with selectable text.");
    const pres = new PptxGenJS();
    pres.layout = "LAYOUT_16x9";
    const chunks = txt.match(/.{1,1500}/gs) || [txt];
    chunks.slice(0, 40).forEach((chunk) => {
      const s = pres.addSlide();
      s.addText(chunk, { x: 0.4, y: 0.4, w: 9, h: 5, fontSize: 14 });
    });
    const blob = await pres.write({ outputType: "blob" });
    downloadBlob(blob, "from-pdf.pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation");
  }

  async function runWordToPdf() {
    const mammoth = window.mammoth;
    const file = ui.getInput("docx").files[0];
    if (!file) throw new Error("Pick a .docx file.");
    const ab = await file.arrayBuffer();
    const { value: html } = await mammoth.convertToHtml({ arrayBuffer: ab });
    const w = window.open("");
    w.document.write(
      `<!DOCTYPE html><html><head><title>Print</title></head><body>${html}<script>document.title='Print to PDF';</script></body></html>`
    );
    w.document.close();
    return "Use the new tab: File → Print → Save as PDF (spec-compliant Word→PDF).";
  }

  async function runExcelToPdf() {
    const XLSX = window.XLSX;
    const file = ui.getInput("xlsx").files[0];
    if (!file) throw new Error("Pick .xlsx");
    const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
    const sh = wb.Sheets[wb.SheetNames[0]];
    const html = XLSX.utils.sheet_to_html(sh);
    const w = window.open("");
    w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Table</title></head><body>${html}</body></html>`);
    w.document.close();
    return "Print new tab → Save as PDF.";
  }

  async function runPptToPdf() {
    const file = ui.getInput("pptx").files[0];
    if (!file) throw new Error("Pick .pptx");
    const txt = await pptxToText(file);
    const out = await textToPdfDoc(txt);
    downloadBlob(await out.save(), "from-pptx.pdf", "application/pdf");
  }

  async function runHtmlToPdf() {
    const html = ui.getInput("html").value;
    const w = window.open("");
    w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>${html}</body></html>`);
    w.document.close();
    return "Print → Save as PDF.";
  }

  async function runFormFillerTry() {
    const { PDFDocument } = pl();
    const file = ui.getInput("pdf").files[0];
    if (!file) throw new Error("Pick PDF.");
    const raw = ui.getInput("fields").value.trim();
    if (!raw) throw new Error("Enter JSON map fieldName:textValue");
    const map = JSON.parse(raw);
    const doc = await PDFDocument.load(await file.arrayBuffer());
    let form;
    try {
      form = doc.getForm();
    } catch {
      throw new Error("No AcroForm on this PDF.");
    }
    for (const [k, v] of Object.entries(map)) {
      try {
        const f = form.getTextField(k);
        f.setText(String(v));
      } catch {
        try {
          form.getCheckBox(k).check();
        } catch {
          /* skip */
        }
      }
    }
    try {
      doc.getForm().flatten();
    } catch {
      /* no AcroForm */
    }
    downloadBlob(await doc.save(), "form-filled.pdf", "application/pdf");
  }

  async function runRequestSigs() {
    const emails = ui.getInput("emails").value.trim();
    const subj = encodeURIComponent(ui.getInput("subj").value || "Please sign");
    const body = encodeURIComponent(
      `Please review and sign the attached PDF.\nRecipients: ${emails}\n\n(Send your file manually — extension cannot upload to Sign.com.)`
    );
    window.location.href = `mailto:${emails.split(",")[0].trim()}?subject=${subj}&body=${body}`;
    return "Mail client opened with template.";
  }

  async function runShareLink() {
    const file = ui.getInput("pdf").files[0];
    if (!file) throw new Error("Pick PDF.");
    const buf = await file.arrayBuffer();
    if (buf.byteLength > 2_000_000) {
      return "File too large for data-URL clipboard. Use system share or upload to your own cloud.";
    }
    const u8 = new Uint8Array(buf);
    const b64 = uint8ToBase64(u8);
    await navigator.clipboard.writeText(
      `data:application/pdf;base64,${b64.slice(0, 80)}… (truncated in note) Full length ${b64.length}`
    );
    return "Truncated preview copied. Host a real share link on your server for production.";
  }

  async function runProtectPdf() {
    const file = ui.getInput("pdf").files[0];
    if (!file) throw new Error("Pick a PDF.");
    const userPass = ui.getInput("protuser").value;
    if (!userPass) throw new Error("Enter an open password.");
    const ownerPass = ui.getInput("protowner").value.trim();
    const bytes = new Uint8Array(await file.arrayBuffer());
    const out = await encryptPDF(bytes, userPass, ownerPass || null);
    downloadBlob(out, "protected.pdf", "application/pdf");
  }

  function wireInteractiveTool(setupFn) {
    return {
      setup() {
        pageToolController = setupFn({
          form: $form,
          previewHost: $previewHost,
          goButton: $go,
          getPdfLib: pl,
          PdfJs,
          parsePageList,
          parseOrder,
          downloadBlob,
          renderSubset: renderPreviewPdfPagesSubset,
          renderFullPreview: renderPreviewPdfPages,
          openPdfPreview: openPdfPreviewModal,
        });
      },
      run: async () => {
        if (!pageToolController) throw new Error("Tool UI not ready.");
        await pageToolController.run();
      },
    };
  }

  const TOOLS = {
    "compress-pdf": {
      title: "Compress PDF",
      subtitle: "Low/Medium = rebuild + optimize (keeps text). High = JPEG pages (smallest, image-like). 100% local.",
      setup() {
        ui.addFileRow("PDF", ".pdf", false, "pdf");
        ui.addSelectRow("Level", "lvl", [
          { value: "low", label: "Low (keep structure, lighter save)" },
          { value: "med", label: "Medium (object streams, recommended)" },
          { value: "high", label: "High (rasterize — smallest, no select/copy text)" },
        ]);
      },
      run: runCompress,
    },
    "pdf-converter": {
      title: "PDF converter hub",
      subtitle: "Open any conversion tool. All processing runs on your device.",
      setup() {
        ui.addSelectRow("Choose tool", "fmt", [
          { value: "pdf-to-word", label: "PDF → Word (.docx, text)" },
          { value: "pdf-to-excel", label: "PDF → Excel (.xlsx, text rows)" },
          { value: "pdf-to-ppt", label: "PDF → PowerPoint (.pptx, text slides)" },
          { value: "pdf-to-jpg", label: "PDF → JPG (page images)" },
          { value: "word-to-pdf", label: "Word → PDF (print tab)" },
          { value: "excel-to-pdf", label: "Excel → PDF (print tab)" },
          { value: "ppt-to-pdf", label: "PowerPoint → PDF (text PDF)" },
          { value: "jpg-to-pdf", label: "Images → PDF (JPEG, PNG, WebP)" },
          { value: "txt-to-pdf", label: "TXT → PDF" },
          { value: "html-to-pdf", label: "HTML → PDF (print tab)" },
          { value: "rtf-to-pdf", label: "RTF → PDF (plain text PDF)" },
          { value: "odt-to-pdf", label: "ODT → PDF (text extract)" },
        ]);
        const sel = ui.getInput("fmt");
        const goBtn = document.createElement("button");
        goBtn.type = "button";
        goBtn.className = "go";
        goBtn.textContent = "Open selected tool";
        goBtn.style.marginTop = "10px";
        goBtn.onclick = () => {
          location.hash = sel.value;
        };
        $("form").appendChild(goBtn);
      },
      run: async () => "Pick a tool above, then “Open selected tool”.",
    },
    "merge-pdf": {
      title: "Merge PDF",
      subtitle: "Left: + add files, drag tiles to reorder. Right: full-page preview with pagination. Run downloads the merged PDF.",
      setup() {
        mergePdfController = setupMergePdfUi();
      },
      run: runMergePdfFromUi,
    },
    "split-pdf": {
      title: "Split PDF",
      subtitle:
        "Drag pages into parts on the left. Right: full-page preview with pagination. Run when every page is assigned.",
      setup() {
        splitPdfController = setupSplitPdfUi();
      },
      run: runSplitPdfFromUi,
    },
    "rotate-pdf": {
      title: "Rotate PDF",
      subtitle: "All pages same angle, or per-page map. Use Preview rotated PDF for a blurred-backdrop popup.",
      setup() {
        ui.addFileRow("PDF", ".pdf", false, "pdf");
        ui.addSelectRow("Mode", "rmode", [
          { value: "all", label: "Same for all" },
          { value: "each", label: "Per-page" },
        ]);
        ui.addSelectRow("Angle (all mode)", "angle", [
          { value: "90", label: "90°" },
          { value: "180", label: "180°" },
          { value: "270", label: "270°" },
        ]);
        ui.addTextAreaRow("Per-page (e.g. 1-3:90)", "perpage", "1:90");
        const prevRot = document.createElement("div");
        prevRot.className = "row";
        const rb = document.createElement("button");
        rb.type = "button";
        rb.className = "go";
        rb.textContent = "Preview rotated PDF";
        rb.onclick = async () => {
          try {
            $status.textContent = "";
            await openPdfPreviewModal(await buildRotatedPdfBytes(), "Rotated PDF (preview)");
          } catch (e) {
            $status.textContent = "Error: " + (e instanceof Error ? e.message : String(e));
          }
        };
        prevRot.appendChild(rb);
        $form.appendChild(prevRot);
      },
      run: runRotateAdv,
    },
    "delete-pdf-pages": {
      title: "Delete PDF pages",
      subtitle: "Remove pages with live preview, Undo/Redo, then confirm and Run to download.",
      ...wireInteractiveTool(setupDeletePdfTool),
    },
    "extract-pdf-pages": {
      title: "Extract PDF pages",
      subtitle: "Keep selected pages only — preview hides the rest. Undo/Redo, confirm, then download.",
      ...wireInteractiveTool(setupExtractPdfTool),
    },
    "organize-pdf": {
      title: "Organize PDF",
      subtitle: "Drag page tiles to reorder, Preview order in the right panel, confirm, then download.",
      ...wireInteractiveTool(setupOrganizePdfTool),
    },
    "edit-pdf": {
      title: "Edit PDF (image overlay)",
      subtitle:
        "Cover box + replacement text for visual ‘edits’, plus image/text overlays. Preview in popup or the right column.",
      ...wireInteractiveTool(setupEditPdfTool),
    },
    "pdf-annotator": {
      title: "PDF annotator",
      subtitle:
        "Markup canvas lives in the wide preview column; popup shows the exported PDF. Highlight, draw, notes, stamps, and more.",
      ...wireInteractiveTool(setupAnnotatorPdfTool),
    },
    "pdf-reader": {
      title: "PDF reader",
      subtitle: "Open a PDF and search on the left. The right column is full-screen page view with pagination.",
      setup() {
        ui.hideNote();
        $go.classList.add("hidden");
        ui.addFileRow("PDF", ".pdf", false, "pdf");
        const searchRow = document.createElement("div");
        searchRow.className = "row";
        searchRow.innerHTML =
          '<label>Search text</label><input type="search" name="readersearch" placeholder="Jump to pages containing…" />';
        $form.appendChild(searchRow);
        const fileInp = /** @type {HTMLInputElement} */ ($form.querySelector('input[name="pdf"]'));
        const searchInp = /** @type {HTMLInputElement} */ ($form.querySelector('input[name="readersearch"]'));
        if (!$previewHost) throw new Error("Preview host missing");
        pdfReaderTeardown = mountPdfReaderUi($previewHost, {
          chromeless: true,
          fileInput: fileInp,
          searchInput: searchInp,
        });
      },
      run: async () =>
        "Use the preview panel: choose a PDF, then search to highlight matching pages.",
    },
    "number-pages": {
      title: "Number pages",
      setup() {
        ui.addFileRow("PDF", ".pdf", false, "pdf");
        ui.addSelectRow("Position", "npos", [
          { value: "bottom-center", label: "Bottom center" },
          { value: "top-center", label: "Top center" },
          { value: "bottom-left", label: "Bottom left" },
          { value: "bottom-right", label: "Bottom right" },
          { value: "top-left", label: "Top left" },
          { value: "top-right", label: "Top right" },
        ]);
        ui.addTextRow("Font size", "nsize", "10");
      },
      run: runNumberAdv,
    },
    "crop-pdf": {
      title: "Crop PDF",
      subtitle: "Carousel through pages, drag a crop on the canvas per page, preview in a dialog, confirm, then download.",
      ...wireInteractiveTool(setupCropPdfTool),
    },
    "redact-pdf": {
      title: "Redact PDF",
      subtitle: "Black rectangles in PDF coordinates (not cryptographic).",
      setup() {
        ui.addFileRow("PDF", ".pdf", false, "pdf");
        ui.addTextAreaRow('Rects "page:left,bottom,w,h" per line', "rects", "1:40,40,200,20");
      },
      run: runRedactBoxes,
    },
    "watermark-pdf": {
      title: "Watermark PDF",
      setup() {
        ui.addFileRow("PDF", ".pdf", false, "pdf");
        ui.addTextRow("Text (optional)", "wtext", "DRAFT");
        ui.addFileRow("Image watermark (optional)", "image/png,image/jpeg", false, "wimg");
        ui.addSelectRow("Position", "wpos", [
          { value: "c", label: "Center" },
          { value: "tl", label: "Top left" },
          { value: "tr", label: "Top right" },
          { value: "bl", label: "Bottom left" },
          { value: "br", label: "Bottom right" },
        ]);
        ui.addTextRow("Opacity", "wopacity", "0.35");
      },
      run: runWatermarkFull,
    },
    "pdf-form-filler": {
      title: "PDF form filler",
      subtitle: 'JSON e.g. {"Field1":"hello","Check1":true}',
      setup() {
        ui.addFileRow("PDF", ".pdf", false, "pdf");
        ui.addTextAreaRow("Fields JSON", "fields", '{"Field1":"value"}');
      },
      run: runFormFillerTry,
    },
    "share-pdf": {
      title: "Share PDF",
      subtitle: "System share or clipboard note for small files.",
      setup() {
        ui.addFileRow("PDF", ".pdf", false, "pdf");
      },
      run: async () => {
        const file = ui.getInput("pdf").files[0];
        const blob = new Blob([await file.arrayBuffer()], { type: "application/pdf" });
        const fobj = new File([blob], file.name, { type: "application/pdf" });
        if (navigator.share?.canShare?.({ files: [fobj] })) {
          await navigator.share({ files: [fobj], title: file.name });
          return "Shared.";
        }
        return runShareLink();
      },
    },
    "pdf-to-word": {
      title: "PDF to Word",
      setup() {
        ui.addFileRow("PDF", ".pdf", false, "pdf");
      },
      run: runPdfToWord,
    },
    "pdf-to-excel": {
      title: "PDF to Excel",
      setup() {
        ui.addFileRow("PDF", ".pdf", false, "pdf");
      },
      run: runPdfToExcel,
    },
    "pdf-to-ppt": {
      title: "PDF to PPT",
      setup() {
        ui.addFileRow("PDF", ".pdf", false, "pdf");
      },
      run: runPdfToPpt,
    },
    "pdf-to-jpg": {
      title: "PDF to JPG",
      setup() {
        ui.addFileRow("PDF", ".pdf", false, "pdf");
        ui.addSelectRow("Pages", "jpgsel", [
          { value: "all", label: "All" },
          { value: "pick", label: "List" },
        ]);
        ui.addTextRow("Page list", "jpgpages", "1-3");
        ui.addTextRow("Scale", "jpgscale", "2");
      },
      run: runPdfToJpg,
    },
    "word-to-pdf": {
      title: "Word to PDF",
      setup() {
        ui.addFileRow("DOCX", ".docx", false, "docx");
      },
      run: runWordToPdf,
    },
    "excel-to-pdf": {
      title: "Excel to PDF",
      setup() {
        ui.addFileRow("XLSX", ".xlsx", false, "xlsx");
      },
      run: runExcelToPdf,
    },
    "ppt-to-pdf": {
      title: "PPT to PDF",
      setup() {
        ui.addFileRow("PPTX", ".pptx", false, "pptx");
      },
      run: runPptToPdf,
    },
    "jpg-to-pdf": {
      title: "Images to PDF",
      subtitle: "JPEG, PNG, or WebP — one page per image.",
      setup() {
        ui.addFileRow("Images", "image/jpeg,image/png,image/webp", true, "img");
      },
      run: async () => {
        const { PDFDocument } = pl();
        const files = [...ui.getInput("img").files];
        if (!files.length) throw new Error("Pick at least one image.");
        const out = await PDFDocument.create();
        for (const file of files) {
          const buf = await file.arrayBuffer();
          const low = file.name.toLowerCase();
          const mime = file.type || "";
          let image;
          if (low.endsWith(".png") || mime === "image/png") image = await out.embedPng(buf);
          else if (low.endsWith(".webp") || mime === "image/webp") {
            const bmp = await createImageBitmap(new Blob([buf], { type: "image/webp" }));
            const c = document.createElement("canvas");
            c.width = bmp.width;
            c.height = bmp.height;
            c.getContext("2d").drawImage(bmp, 0, 0);
            const pngBlob = await new Promise((res) => c.toBlob(res, "image/png"));
            image = await out.embedPng(await pngBlob.arrayBuffer());
          } else image = await out.embedJpg(buf);
          const page = out.addPage([image.width, image.height]);
          page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
        }
        downloadBlob(await out.save(), "images.pdf", "application/pdf");
      },
    },
    "html-to-pdf": {
      title: "HTML to PDF",
      setup() {
        ui.addTextAreaRow("HTML", "html", "<h1>Hello</h1>");
      },
      run: runHtmlToPdf,
    },
    "txt-to-pdf": {
      title: "TXT to PDF",
      setup() {
        ui.addTextAreaRow("Text", "txt", "");
      },
      run: async () => {
        const out = await textToPdfDoc(ui.getInput("txt").value);
        downloadBlob(await out.save(), "text.pdf", "application/pdf");
      },
    },
    "rtf-to-pdf": {
      title: "RTF to PDF",
      setup() {
        ui.addFileRow("RTF", ".rtf", false, "rtf");
      },
      run: async () => {
        const txt = rtfToPlain(await ui.getInput("rtf").files[0].text());
        downloadBlob(await (await textToPdfDoc(txt)).save(), "rtf.pdf", "application/pdf");
      },
    },
    "odt-to-pdf": {
      title: "ODT to PDF",
      setup() {
        ui.addFileRow("ODT", ".odt", false, "odt");
      },
      run: async () => {
        const txt = await odtToText(ui.getInput("odt").files[0]);
        downloadBlob(await (await textToPdfDoc(txt)).save(), "odt.pdf", "application/pdf");
      },
    },
    "sign-pdf": {
      title: "Sign PDF",
      setup() {
        ui.addFileRow("PDF", ".pdf", false, "pdf");
        ui.addTextRow("Page", "sigpage", "1");
        ui.addTextRow("X", "sigx", "");
        ui.addTextRow("Y", "sigy", "");
        const c = document.createElement("canvas");
        c.id = "sigcanvas";
        c.setAttribute("name", "sigcanvas");
        c.width = 420;
        c.height = 140;
        c.style.border = "1px solid #888";
        const cx = c.getContext("2d");
        let d = false;
        c.onmousedown = (e) => {
          d = true;
          cx.beginPath();
          cx.moveTo(e.offsetX, e.offsetY);
        };
        c.onmouseup = () => (d = false);
        c.onmousemove = (e) => {
          if (!d) return;
          cx.lineWidth = 2;
          cx.lineTo(e.offsetX, e.offsetY);
          cx.stroke();
        };
        const clr = document.createElement("button");
        clr.type = "button";
        clr.textContent = "Clear signature";
        clr.onclick = () => {
          cx.clearRect(0, 0, c.width, c.height);
        };
        $form.appendChild(c);
        $form.appendChild(clr);
      },
      run: runSignDraw,
    },
    "request-signatures": {
      title: "Request signatures",
      setup() {
        ui.addTextRow("Recipient emails", "emails", "a@b.com, c@d.com");
        ui.addTextRow("Subject", "subj", "Please sign");
      },
      run: runRequestSigs,
    },
    "unlock-pdf": {
      title: "Unlock PDF",
      setup() {
        ui.addFileRow("PDF", ".pdf", false, "pdf");
        ui.addTextRow("Password", "pass", "", "password");
      },
      run: async () => {
        const { PDFDocument } = pl();
        const file = ui.getInput("pdf").files[0];
        const pass = ui.getInput("pass").value;
        const src = await PDFDocument.load(await file.arrayBuffer(), pass ? { password: pass } : {});
        downloadBlob(await src.save(), "unlocked.pdf", "application/pdf");
      },
    },
    "protect-pdf": {
      title: "Protect PDF",
      subtitle: "RC4 128-bit open password (standard security). Already-encrypted PDFs load with ignore flag — Unlock first if this fails.",
      setup() {
        ui.addFileRow("PDF", ".pdf", false, "pdf");
        ui.addTextRow("Open password", "protuser", "required — prompts in PDF readers", "password");
        ui.addTextRow("Owner password (optional)", "protowner", "leave blank to reuse open password", "password");
      },
      run: runProtectPdf,
    },
    "flatten-pdf": {
      title: "Flatten PDF",
      setup() {
        ui.addFileRow("PDF", ".pdf", false, "pdf");
      },
      run: async () => {
        const { PDFDocument } = pl();
        const src = await PDFDocument.load(await ui.getInput("pdf").files[0].arrayBuffer());
        try {
          const form = src.getForm();
          form.flatten();
        } catch {
          /* no form */
        }
        downloadBlob(await src.save(), "flattened.pdf", "application/pdf");
      },
    },
    "pdf-scanner": {
      title: "PDF scanner",
      subtitle: "Combine phone/camera photos (JPEG, PNG, WebP) into one PDF.",
      setup() {
        ui.addFileRow("Photos", "image/jpeg,image/png,image/webp", true, "img");
      },
      run: async () => {
        const t = TOOLS["jpg-to-pdf"];
        return t.run();
      },
    },
  };

  function mountTool() {
    mergePdfController = null;
    splitPdfController = null;
    if (pageToolController?.teardown) {
      pageToolController.teardown();
    }
    pageToolController = null;
    if (pdfReaderTeardown) {
      pdfReaderTeardown();
      pdfReaderTeardown = null;
    }
    clearPaginatedPreview();
    previewRenderGen++;
    const toolId = getToolIdFromLocation();
    $status.textContent = "";

    if (!toolId) {
      currentToolForPreview = "";
      $title.textContent = "PDF & document toolkit";
      $subtitle.textContent = "Select a tool from the sidebar to get started.";
      ui.hideNote();
      $form.innerHTML = "";
      $go.classList.add("hidden");
      showPreviewWelcome();
      return;
    }

    currentToolForPreview = toolId;

    const def = TOOLS[toolId];
    if (!def) {
      $title.textContent = "Unknown tool";
      $subtitle.textContent = toolId || "Missing id";
      ui.hideNote();
      $form.innerHTML = "";
      $go.classList.add("hidden");
      showPreviewMessage("Unknown tool", `No handler for “${toolId}”.`);
      return;
    }

    $title.textContent = def.title;
    $subtitle.textContent = def.subtitle || "";
    ui.hideNote();
    $form.innerHTML = "";
    $go.classList.remove("hidden");
    if ($previewHost) {
      $previewHost.classList.remove("scrollbar-frost", "overflow-y-auto", "p-4", "sm:p-5");
      $previewHost.innerHTML = "";
    }
    def.setup();

    if (
      toolId !== "merge-pdf" &&
      toolId !== "split-pdf" &&
      toolId !== "pdf-reader" &&
      !INTERACTIVE_PAGE_TOOLS.has(toolId)
    ) {
      void primePreviewFromFormIfPdf();
    }

    if (toolId === "pdf-converter") {
      showPreviewMessage(
        "Converter hub",
        "Pick a format and open a tool. The preview column updates when you choose PDFs or images.",
      );
    }

    $go.onclick = async () => {
      $status.textContent = "";
      $go.disabled = true;
      try {
        const msg = await def.run();
        $status.textContent = msg || "Done — check downloads.";
      } catch (e) {
        $status.textContent = "Error: " + (e instanceof Error ? e.message : String(e));
      } finally {
        $go.disabled = false;
      }
    };
  }

  window.addEventListener("hashchange", mountTool);
  mountTool();
}

boot();
