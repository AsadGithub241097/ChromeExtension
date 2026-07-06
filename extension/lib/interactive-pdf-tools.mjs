/**
 * Rich UI for delete / extract / organize / edit / crop / annotate tools.
 * All coordinates for crop & annotate stored normalized 0–1 vs rendered canvas (overlay).
 */

/** @param {typeof import("./pdfjs.mjs")} PdfJs */
async function jpegThumbToCanvas(PdfJs, bytes, pageNum1, canvas, scale, maxCssW, maxCssH) {
  const blob = await PdfJs.renderPageToJpegBlob(bytes, pageNum1, scale, 0.86);
  const bm = await createImageBitmap(blob);
  let w = bm.width;
  let h = bm.height;
  if (w > maxCssW) {
    h = Math.round(h * (maxCssW / w));
    w = maxCssW;
  }
  if (maxCssH && h > maxCssH) {
    w = Math.round(w * (maxCssH / h));
    h = maxCssH;
  }
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")?.drawImage(bm, 0, 0, w, h);
  bm.close();
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function toolBtn(text, variant = "secondary") {
  const b = el("button", variant === "primary" ? "go" : "merge-pdf-add");
  b.type = "button";
  b.classList.add("!min-w-0", "!px-3", "!py-2", "!size-auto");
  b.textContent = text;
  return b;
}

/**
 * @typedef {object} InteractiveCtx
 * @property {HTMLElement} form
 * @property {HTMLElement | null} previewHost
 * @property {HTMLButtonElement} goButton
 * @property {() => any} getPdfLib
 * @property {typeof import("./pdfjs.mjs")} PdfJs
 * @property {(s: string) => number[]} parsePageList
 * @property {(s: string, n: number) => number[]} parseOrder
 * @property {(data: BlobPart, name: string, mime?: string) => void} downloadBlob
 * @property {(bytes: Uint8Array, pages: number[], meta?: object) => Promise<void>} renderSubset
 * @property {(bytes: Uint8Array, opts?: object) => Promise<void>} renderFullPreview
 * @property {(bytes: Uint8Array, title?: string) => Promise<void>} [openPdfPreview]
 */

/** @param {InteractiveCtx} ctx */
export function setupDeletePdfTool(ctx) {
  const { form, goButton, getPdfLib, parsePageList, downloadBlob, renderSubset, PdfJs } = ctx;
  let pdfBytes = /** @type {Uint8Array | null} */ (null);
  let pageCount = 0;
  const removed = new Set();
  const undo = /** @type {Set<number>[]} */ ([]);
  const redo = /** @type {Set<number>[]} */ ([]);
  let confirmed = false;

  const root = el("div", "row");
  root.innerHTML = `<label>PDF</label><input type="file" name="pdf" accept="application/pdf" />`;
  const fileInp = /** @type {HTMLInputElement} */ (root.querySelector('input[type="file"]'));
  const pagesInp = el("input", "w-full rounded-xl border px-3 py-2 text-sm");
  pagesInp.type = "text";
  pagesInp.placeholder = "e.g. 2, 5-7";
  const pagesRow = el("div", "row");
  pagesRow.appendChild(el("label", "", "Pages to remove"));
  pagesRow.appendChild(pagesInp);

  const btns = el("div", "tool-actions");
  const btnDel = toolBtn("Delete (apply to preview)");
  const btnUndo = toolBtn("Undo");
  const btnRedo = toolBtn("Redo");
  const btnReset = toolBtn("Reset all marks");
  const btnConfirm = toolBtn("Confirm — enable download", "primary");
  btns.append(btnDel, btnUndo, btnRedo, btnReset, btnConfirm);

  const hint = el("p", "merge-pdf-hint");
  hint.textContent =
    "Enter page numbers, click Delete to hide them in the preview. Undo/Redo adjusts your marks. Confirm, then use Download.";

  form.appendChild(root);
  form.appendChild(pagesRow);
  form.appendChild(btns);
  form.appendChild(hint);

  goButton.textContent = "Download PDF";
  goButton.disabled = true;

  function snap() {
    undo.push(new Set(removed));
    redo.length = 0;
  }

  async function refreshPreview() {
    if (!pdfBytes) return;
    const keep = [];
    for (let p = 1; p <= pageCount; p++) if (!removed.has(p)) keep.push(p);
    await renderSubset(pdfBytes, keep, { title: "After deletions (preview)", totalPages: pageCount });
  }

  async function loadFile(f) {
    pdfBytes = new Uint8Array(await f.arrayBuffer());
    pageCount = await PdfJs.getPdfPageCount(pdfBytes);
    removed.clear();
    undo.length = 0;
    redo.length = 0;
    confirmed = false;
    goButton.disabled = true;
    await refreshPreview();
  }

  fileInp.addEventListener("change", () => {
    const f = fileInp.files?.[0];
    if (f) void loadFile(f);
  });

  btnDel.addEventListener("click", async () => {
    if (!pdfBytes) return;
    const pages = parsePageList(pagesInp.value);
    if (!pages.length) return;
    snap();
    for (const p of pages) {
      if (p >= 1 && p <= pageCount) removed.add(p);
    }
    const keep = [];
    for (let p = 1; p <= pageCount; p++) if (!removed.has(p)) keep.push(p);
    if (!keep.length) {
      alert("Cannot remove every page.");
      undo.pop();
      for (const p of pages) removed.delete(p);
      return;
    }
    await refreshPreview();
  });

  btnUndo.addEventListener("click", async () => {
    const s = undo.pop();
    if (!s) return;
    redo.push(new Set(removed));
    removed.clear();
    for (const x of s) removed.add(x);
    await refreshPreview();
  });

  btnRedo.addEventListener("click", async () => {
    const s = redo.pop();
    if (!s) return;
    undo.push(new Set(removed));
    removed.clear();
    for (const x of s) removed.add(x);
    await refreshPreview();
  });

  btnReset.addEventListener("click", async () => {
    if (!pdfBytes) return;
    snap();
    removed.clear();
    confirmed = false;
    goButton.disabled = true;
    await refreshPreview();
  });

  btnConfirm.addEventListener("click", () => {
    if (!pdfBytes) return;
    const keep = [];
    for (let p = 1; p <= pageCount; p++) if (!removed.has(p)) keep.push(p);
    if (!keep.length) return;
    confirmed = true;
    goButton.disabled = false;
  });

  return {
    async run() {
      const { PDFDocument } = getPdfLib();
      if (!pdfBytes) throw new Error("Pick a PDF.");
      if (!confirmed) throw new Error('Click "Confirm — enable download" first.');
      const keep = [];
      for (let p = 1; p <= pageCount; p++) if (!removed.has(p)) keep.push(p);
      if (!keep.length) throw new Error("Cannot remove all pages.");
      const src = await PDFDocument.load(pdfBytes);
      const out = await PDFDocument.create();
      (await out.copyPages(src, keep.map((p) => p - 1))).forEach((p) => out.addPage(p));
      downloadBlob(await out.save(), "deleted.pdf", "application/pdf");
    },
    teardown() {},
  };
}

/** @param {InteractiveCtx} ctx */
export function setupExtractPdfTool(ctx) {
  const { form, goButton, getPdfLib, parsePageList, downloadBlob, renderSubset, PdfJs } = ctx;
  let pdfBytes = /** @type {Uint8Array | null} */ (null);
  let pageCount = 0;
  /** @type {Set<number>} */
  let keep = new Set();
  const undo = /** @type {Set<number>[]} */ ([]);
  const redo = /** @type {Set<number>[]} */ ([]);
  let confirmed = false;

  const root = el("div", "row");
  root.innerHTML = `<label>PDF</label><input type="file" name="pdf" accept="application/pdf" />`;
  const fileInp = /** @type {HTMLInputElement} */ (root.querySelector('input[type="file"]'));
  const pagesInp = el("input", "w-full rounded-xl border px-3 py-2 text-sm");
  pagesInp.type = "text";
  pagesInp.placeholder = "e.g. 1, 3, 5-8";
  const pagesRow = el("div", "row");
  pagesRow.appendChild(el("label", "", "Pages to keep"));
  pagesRow.appendChild(pagesInp);

  const btns = el("div", "tool-actions");
  const btnApply = toolBtn("Extract");
  const btnUndo = toolBtn("Undo");
  const btnRedo = toolBtn("Redo");
  const btnAll = toolBtn("Select all pages");
  const btnConfirm = toolBtn("Confirm — show download", "primary");
  btns.append(btnApply, btnUndo, btnRedo, btnAll, btnConfirm);

  const hint = el("p", "merge-pdf-hint");
  hint.textContent =
    "Choose pages to keep, click Extract to update the preview. Other pages disappear from the preview. Undo/Redo supported.";

  form.appendChild(root);
  form.appendChild(pagesRow);
  form.appendChild(btns);
  form.appendChild(hint);

  goButton.textContent = "Download PDF";
  goButton.disabled = true;

  function snapK() {
    undo.push(new Set(keep));
    redo.length = 0;
  }

  async function refreshPreview() {
    if (!pdfBytes) return;
    const list = [...keep].filter((p) => p >= 1 && p <= pageCount).sort((a, b) => a - b);
    await renderSubset(pdfBytes, list, { title: "Extract preview (kept pages)", totalPages: pageCount });
  }

  async function loadFile(f) {
    pdfBytes = new Uint8Array(await f.arrayBuffer());
    pageCount = await PdfJs.getPdfPageCount(pdfBytes);
    keep = new Set(Array.from({ length: pageCount }, (_, i) => i + 1));
    undo.length = 0;
    redo.length = 0;
    confirmed = false;
    goButton.disabled = true;
    await refreshPreview();
  }

  fileInp.addEventListener("change", () => {
    const f = fileInp.files?.[0];
    if (f) void loadFile(f);
  });

  btnApply.addEventListener("click", async () => {
    if (!pdfBytes) return;
    const next = new Set(parsePageList(pagesInp.value).filter((p) => p >= 1 && p <= pageCount));
    if (!next.size) return;
    snapK();
    keep = next;
    await refreshPreview();
  });

  btnUndo.addEventListener("click", async () => {
    const s = undo.pop();
    if (!s) return;
    redo.push(new Set(keep));
    keep = new Set(s);
    await refreshPreview();
  });

  btnRedo.addEventListener("click", async () => {
    const s = redo.pop();
    if (!s) return;
    undo.push(new Set(keep));
    keep = new Set(s);
    await refreshPreview();
  });

  btnAll.addEventListener("click", async () => {
    if (!pdfBytes) return;
    snapK();
    keep = new Set(Array.from({ length: pageCount }, (_, i) => i + 1));
    pagesInp.value = Array.from(keep).join(",");
    await refreshPreview();
  });

  btnConfirm.addEventListener("click", () => {
    if (!pdfBytes || !keep.size) return;
    confirmed = true;
    goButton.disabled = false;
  });

  return {
    async run() {
      const { PDFDocument } = getPdfLib();
      if (!pdfBytes) throw new Error("Pick a PDF.");
      if (!confirmed) throw new Error('Click "Confirm — show download" first.');
      const idx = [...keep]
        .filter((p) => p >= 1 && p <= pageCount)
        .sort((a, b) => a - b)
        .map((p) => p - 1);
      if (!idx.length) throw new Error("No pages to extract.");
      const src = await PDFDocument.load(pdfBytes);
      const out = await PDFDocument.create();
      (await out.copyPages(src, idx)).forEach((p) => out.addPage(p));
      downloadBlob(await out.save(), "extracted.pdf", "application/pdf");
    },
    teardown() {},
  };
}

/** @param {InteractiveCtx} ctx */
export function setupOrganizePdfTool(ctx) {
  const { form, goButton, getPdfLib, downloadBlob, renderSubset, PdfJs } = ctx;
  let pdfBytes = /** @type {Uint8Array | null} */ (null);
  let pageCount = 0;
  /** @type {number[]} 0-based indices in output order */
  let order = [];
  let confirmed = false;
  let strip = el("div", "merge-pdf-strip min-h-[80px]");

  const root = el("div", "row");
  root.innerHTML = `<label>PDF</label><input type="file" name="pdf" accept="application/pdf" />`;
  const fileInp = /** @type {HTMLInputElement} */ (root.querySelector('input[type="file"]'));
  const btns = el("div", "tool-actions");
  const btnPreview = toolBtn("Preview order");
  const btnConfirm = toolBtn("Confirm — enable download", "primary");
  btns.append(btnPreview, btnConfirm);
  const hint = el("p", "merge-pdf-hint mb-3");
  hint.textContent = "Drag page tiles to reorder. Preview order updates the right panel. Then confirm and download.";

  form.appendChild(root);
  const labelStrip = el("label", "", "Page order (drag)");
  const stripRow = el("div", "row");
  stripRow.appendChild(labelStrip);
  stripRow.appendChild(strip);
  form.appendChild(stripRow);
  form.appendChild(btns);
  form.appendChild(hint);

  goButton.textContent = "Download PDF";
  goButton.disabled = true;

  let stripGen = 0;

  async function renderStripUi() {
    const g = ++stripGen;
    strip.innerHTML = "";
    if (!pdfBytes || !pageCount) {
      strip.innerHTML = '<p class="merge-pdf-empty">Pick a PDF first.</p>';
      return;
    }
    const tasks = [];
    for (let i = 0; i < order.length; i++) {
      if (g !== stripGen) return;
      const pIdx = order[i];
      const pNum = pIdx + 1;
      const wrap = el("div", "merge-pdf-thumb");
      wrap.draggable = true;
      wrap.dataset.i = String(i);
      const cap = el("div", "merge-pdf-thumb-cap", `Page ${pNum}`);
      const cv = el("canvas", "merge-pdf-thumb-canvas");
      wrap.appendChild(cap);
      wrap.appendChild(cv);
      strip.appendChild(wrap);
      tasks.push(jpegThumbToCanvas(PdfJs, pdfBytes, pNum, cv, 0.18, 92).catch(() => {}));
    }
    await Promise.all(tasks);
    if (g !== stripGen) return;

    strip.querySelectorAll(".merge-pdf-thumb").forEach((el) => {
      const thumb = /** @type {HTMLElement} */ (el);
      thumb.addEventListener("dragstart", (e) => {
        const i = parseInt(thumb.dataset.i || "0", 10);
        e.dataTransfer?.setData("text/plain", String(i));
        thumb.classList.add("merge-pdf-thumb--dragging");
      });
      thumb.addEventListener("dragend", () => {
        thumb.classList.remove("merge-pdf-thumb--dragging");
        strip.querySelectorAll(".merge-pdf-thumb--over").forEach((n) => n.classList.remove("merge-pdf-thumb--over"));
      });
      thumb.addEventListener("dragenter", (e) => {
        e.preventDefault();
        thumb.classList.add("merge-pdf-thumb--over");
      });
      thumb.addEventListener("dragleave", () => thumb.classList.remove("merge-pdf-thumb--over"));
      thumb.addEventListener("dragover", (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
      });
      thumb.addEventListener("drop", (e) => {
        e.preventDefault();
        thumb.classList.remove("merge-pdf-thumb--over");
        const from = parseInt(e.dataTransfer?.getData("text/plain") || "", 10);
        const to = parseInt(thumb.dataset.i || "0", 10);
        if (Number.isNaN(from) || Number.isNaN(to) || from === to) return;
        const [it] = order.splice(from, 1);
        order.splice(to, 0, it);
        void renderStripUi();
      });
    });
  }

  fileInp.addEventListener("change", async () => {
    const f = fileInp.files?.[0];
    if (!f) return;
    pdfBytes = new Uint8Array(await f.arrayBuffer());
    pageCount = await PdfJs.getPdfPageCount(pdfBytes);
    order = Array.from({ length: pageCount }, (_, i) => i);
    confirmed = false;
    goButton.disabled = true;
    await renderStripUi();
    await renderSubset(
      pdfBytes,
      order.map((i) => i + 1),
      { title: "Current order (preview)", totalPages: pageCount },
    );
  });

  btnPreview.addEventListener("click", async () => {
    if (!pdfBytes) return;
    await renderSubset(pdfBytes, order.map((i) => i + 1), {
      title: "Reordered sequence (preview)",
      totalPages: pageCount,
    });
  });

  btnConfirm.addEventListener("click", () => {
    if (!pdfBytes || order.length !== pageCount) return;
    confirmed = true;
    goButton.disabled = false;
  });

  return {
    async run() {
      const { PDFDocument } = getPdfLib();
      if (!pdfBytes) throw new Error("Pick a PDF.");
      if (!confirmed) throw new Error("Preview the order, then confirm.");
      const src = await PDFDocument.load(pdfBytes);
      const out = await PDFDocument.create();
      (await out.copyPages(src, order)).forEach((p) => out.addPage(p));
      downloadBlob(await out.save(), "reordered.pdf", "application/pdf");
    },
    teardown() {},
  };
}

/** @param {InteractiveCtx} ctx */
export function setupEditPdfTool(ctx) {
  const { form, goButton, getPdfLib, downloadBlob, renderFullPreview, openPdfPreview } = ctx;
  let lastBytes = /** @type {Uint8Array | null} */ (null);

  const root = el("div", "row");
  root.innerHTML = `<label>PDF</label><input type="file" name="pdf" accept="application/pdf" />`;
  const pdfInp = /** @type {HTMLInputElement} */ (root.querySelector('input[type="file"]'));
  const imgRow = el("div", "row");
  imgRow.innerHTML = `<label>Image overlay (PNG/JPEG)</label><input type="file" name="img" accept="image/png,image/jpeg" />`;
  const pageRow = el("div", "row");
  pageRow.innerHTML = `<label>Image page #</label><input type="text" name="epage" value="1" />`;
  const xIn = el("input", "w-full rounded-xl border px-3 py-2 text-sm");
  xIn.name = "ex";
  xIn.value = "72";
  const yIn = el("input", "w-full rounded-xl border px-3 py-2 text-sm");
  yIn.name = "ey";
  yIn.value = "72";
  const wIn = el("input", "w-full rounded-xl border px-3 py-2 text-sm");
  wIn.name = "ew";
  wIn.value = "200";
  const gRow = el("div", "row");
  gRow.appendChild(el("label", "", "Image position (X Y W)"));
  const g3 = el("div", "flex gap-2 flex-wrap");
  g3.appendChild(xIn);
  g3.appendChild(yIn);
  g3.appendChild(wIn);
  gRow.appendChild(g3);

  const textRow = el("div", "row");
  textRow.appendChild(el("label", "", "Overlay text (optional — drawn as vector text)"));
  const txtIn = el("input", "w-full rounded-xl border px-3 py-2 text-sm");
  txtIn.placeholder = "Leave empty for image-only";
  textRow.appendChild(txtIn);
  const txtMeta = el("div", "flex gap-2 flex-wrap mt-2");
  const tPage = el("input", "w-20 rounded border px-2 py-1 text-sm");
  tPage.value = "1";
  const tX = el("input", "w-20 rounded border px-2 py-1 text-sm");
  tX.value = "72";
  const tY = el("input", "w-20 rounded border px-2 py-1 text-sm");
  tY.value = "500";
  const tSize = el("input", "w-20 rounded border px-2 py-1 text-sm");
  tSize.value = "14";
  txtMeta.append(el("span", "text-xs text-slate-500", "page"), tPage, el("span", "text-xs text-slate-500", "x"), tX, el("span", "text-xs text-slate-500", "y"), tY, el("span", "text-xs text-slate-500", "size"), tSize);
  textRow.appendChild(txtMeta);

  const coverRow = el("div", "row");
  coverRow.appendChild(
    el(
      "label",
      "",
      "Cover old text visually (optional — PDF points: left & bottom of rectangle, width, height)",
    ),
  );
  const covFlex = el("div", "flex flex-wrap gap-2 items-end");
  const covPage = el("input", "w-14 rounded border border-slate-300 px-2 py-1.5 text-sm dark:border-white/20");
  covPage.placeholder = "Pg";
  covPage.value = "1";
  const covL = el("input", "w-16 rounded border border-slate-300 px-2 py-1.5 text-sm dark:border-white/20");
  covL.placeholder = "L";
  const covBt = el("input", "w-16 rounded border border-slate-300 px-2 py-1.5 text-sm dark:border-white/20");
  covBt.placeholder = "B";
  const covW = el("input", "w-16 rounded border border-slate-300 px-2 py-1.5 text-sm dark:border-white/20");
  covW.placeholder = "W";
  const covH = el("input", "w-16 rounded border border-slate-300 px-2 py-1.5 text-sm dark:border-white/20");
  covH.placeholder = "H";
  const covFont = el("input", "w-14 rounded border border-slate-300 px-2 py-1.5 text-sm dark:border-white/20");
  covFont.placeholder = "Sz";
  covFont.value = "11";
  covFlex.append(
    el("span", "text-xs text-slate-500 pb-1", "pg"),
    covPage,
    el("span", "text-xs text-slate-500 pb-1", "L"),
    covL,
    el("span", "text-xs text-slate-500 pb-1", "B"),
    covBt,
    el("span", "text-xs text-slate-500 pb-1", "W"),
    covW,
    el("span", "text-xs text-slate-500 pb-1", "H"),
    covH,
    el("span", "text-xs text-slate-500 pb-1", "text sz"),
    covFont,
  );
  coverRow.appendChild(covFlex);
  const covRep = el("input", "w-full rounded-xl border border-slate-300 px-3 py-2 text-sm mt-2 dark:border-white/20");
  covRep.placeholder = "Replacement text drawn on the white box (optional)";
  coverRow.appendChild(covRep);

  const btnRow = el("div", "tool-actions");
  const btnPrev = toolBtn("Update right-panel preview", "primary");
  const btnPop = toolBtn("Preview in popup");
  btnRow.appendChild(btnPrev);
  btnRow.appendChild(btnPop);

  const note = el("p", "merge-pdf-hint");
  note.innerHTML =
    "<strong>Original PDF text</strong> is stored in complex drawing instructions; true in-browser editing like Word is not available here. Use <strong>Cover…</strong> to paint a white box and optional replacement text, or add image/vector overlays. Acrobat or specialized tools are needed to rewrite embedded fonts as text.";

  form.appendChild(root);
  form.appendChild(imgRow);
  form.appendChild(pageRow);
  form.appendChild(gRow);
  form.appendChild(textRow);
  form.appendChild(coverRow);
  form.appendChild(btnRow);
  form.appendChild(note);

  goButton.textContent = "Download edited PDF";

  const epageIn = /** @type {HTMLInputElement} */ (pageRow.querySelector('input[name="epage"]'));
  const imgInp = /** @type {HTMLInputElement} */ (imgRow.querySelector('input[type="file"]'));

  async function buildBytes() {
    const { PDFDocument, StandardFonts, rgb } = getPdfLib();
    const pdfF = pdfInp.files?.[0];
    if (!pdfF) throw new Error("Pick a PDF.");
    const imgF = imgInp.files?.[0];
    const txt0 = txtIn.value.trim();
    const cPg = (parseInt(covPage.value, 10) || 1) - 1;
    const cL = parseFloat(covL.value) || 0;
    const cB = parseFloat(covBt.value) || 0;
    const cW = parseFloat(covW.value) || 0;
    const cH = parseFloat(covH.value) || 0;
    const hasCover = cW > 0 && cH > 0;
    if (!imgF && !txt0 && !hasCover) throw new Error("Add an image, overlay text, and/or a cover box (W and H > 0).");
    const src = await PDFDocument.load(await pdfF.arrayBuffer());
    if (hasCover) {
      const cp = src.getPage(cPg);
      cp.drawRectangle({ x: cL, y: cB, width: cW, height: cH, color: rgb(1, 1, 1), opacity: 1 });
      const rep = covRep.value.trim();
      if (rep) {
        const font = await src.embedFont(StandardFonts.Helvetica);
        const sz = parseFloat(covFont.value) || 11;
        const ty = cB + Math.min(sz * 1.1, cH - 2);
        cp.drawText(rep, { x: cL + 2, y: ty, size: sz, font, color: rgb(0, 0, 0) });
      }
    }
    const pageIdx = (parseInt(epageIn.value, 10) || 1) - 1;
    const page = src.getPage(pageIdx);
    if (imgF) {
      const buf = await imgF.arrayBuffer();
      let im = imgF.name.toLowerCase().endsWith(".png") ? await src.embedPng(buf) : await src.embedJpg(buf);
      const x = parseFloat(xIn.value) || 72;
      const y = parseFloat(yIn.value) || 72;
      const w = parseFloat(wIn.value) || im.width * 0.5;
      const h = (im.height / im.width) * w;
      page.drawImage(im, { x, y, width: w, height: h });
    }
    const txt = txt0;
    if (txt) {
      const pi = (parseInt(tPage.value, 10) || 1) - 1;
      const tp = src.getPage(pi);
      const font = await src.embedFont(StandardFonts.Helvetica);
      const size = parseFloat(tSize.value) || 12;
      tp.drawText(txt, {
        x: parseFloat(tX.value) || 72,
        y: parseFloat(tY.value) || 72,
        size,
        font,
        color: rgb(0, 0, 0),
      });
    }
    return new Uint8Array(await src.save());
  }

  btnPrev.addEventListener("click", async () => {
    try {
      lastBytes = await buildBytes();
      await renderFullPreview(lastBytes, { title: "After edits (preview)" });
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
    }
  });

  btnPop.addEventListener("click", async () => {
    try {
      lastBytes = await buildBytes();
      if (openPdfPreview) await openPdfPreview(lastBytes, "Edited PDF (preview)");
      else alert("Popup preview is not available.");
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
    }
  });

  pdfInp.addEventListener("change", async () => {
    const f = pdfInp.files?.[0];
    if (!f) return;
    const raw = new Uint8Array(await f.arrayBuffer());
    lastBytes = raw;
    await renderFullPreview(raw, { title: f.name });
  });

  return {
    async run() {
      const bytes = lastBytes ?? (await buildBytes());
      downloadBlob(bytes, "edited.pdf", "application/pdf");
    },
    teardown() {},
  };
}

/** @param {InteractiveCtx} ctx */
export function setupCropPdfTool(ctx) {
  const { form, goButton, getPdfLib, downloadBlob, PdfJs } = ctx;
  const previewHost = ctx.previewHost;
  let pdfBytes = /** @type {Uint8Array | null} */ (null);
  let pageCount = 0;
  let page0 = 0;
  /** @type {Map<number, { nx: number; ny: number; nw: number; nh: number } | null>} */
  const crops = new Map();

  const root = el("div", "row");
  root.innerHTML = `<label>PDF</label><input type="file" name="pdf" accept="application/pdf" />`;
  const fileInp = /** @type {HTMLInputElement} */ (root.querySelector('input[type="file"]'));

  const nav = el("div", "tool-actions !mb-2");
  const btnPrev = toolBtn("← Prev");
  const btnNext = toolBtn("Next →");
  const btnSkip = toolBtn("Skip page (full)");
  const lbl = el("span", "text-sm font-semibold text-slate-600 dark:text-white/70", "");

  const stage = el("div", "relative mb-3 inline-block max-w-full border border-slate-300 rounded-xl overflow-hidden dark:border-white/20");
  const bg = /** @type {HTMLCanvasElement} */ (document.createElement("canvas"));
  const ov = /** @type {HTMLCanvasElement} */ (document.createElement("canvas"));
  ov.style.cssText = "position:absolute;left:0;top:0;pointer-events:auto;cursor:crosshair";
  stage.appendChild(bg);
  stage.appendChild(ov);

  const row2 = el("div", "tool-actions mb-3");
  const btnPreviewDlg = toolBtn("Preview cropped (this page)", "primary");
  const btnConfirm = toolBtn("Confirm all crops — enable download");
  row2.append(btnPreviewDlg, btnConfirm);

  const dlg = /** @type {HTMLDialogElement} */ (document.createElement("dialog"));
  dlg.className =
    "pdf-toolkit-preview-dialog rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-white/10 dark:bg-void max-w-[min(96vw,900px)]";
  dlg.innerHTML = `<p class="text-sm font-bold mb-2 text-slate-800 dark:text-white/90">Cropped preview</p><canvas id="dlgCv" class="max-w-full border rounded-lg"></canvas><div class="mt-3 flex gap-2 justify-end"><button type="button" id="dlgClose" class="merge-pdf-add">Close</button></div>`;

  form.appendChild(root);
  form.appendChild(nav);
  nav.append(btnPrev, lbl, btnNext, btnSkip);
  form.appendChild(stage);
  form.appendChild(row2);
  document.body.appendChild(dlg);
  dlg.querySelector("#dlgClose")?.addEventListener("click", () => dlg.close());

  goButton.textContent = "Download cropped PDF";
  goButton.disabled = true;
  let confirmed = false;

  let drag = false;
  let sx = 0,
    sy = 0;
  let rx = 0,
    ry = 0,
    rw = 0,
    rh = 0;

  function clampRect() {
    const W = bg.width;
    const H = bg.height;
    rx = Math.max(0, Math.min(rx, W - 2));
    ry = Math.max(0, Math.min(ry, H - 2));
    rw = Math.max(8, Math.min(rw, W - rx));
    rh = Math.max(8, Math.min(rh, H - ry));
  }

  function paintOverlay() {
    const c = ov.getContext("2d");
    if (!c) return;
    c.clearRect(0, 0, ov.width, ov.height);
    c.strokeStyle = "#7c3aed";
    c.lineWidth = 2;
    c.setLineDash([6, 4]);
    c.strokeRect(rx, ry, rw, rh);
    c.setLineDash([]);
  }

  ov.addEventListener("mousedown", (e) => {
    const r = ov.getBoundingClientRect();
    drag = true;
    sx = e.clientX - r.left;
    sy = e.clientY - r.top;
    rx = sx;
    ry = sy;
    rw = 0;
    rh = 0;
  });
  ov.addEventListener("mousemove", (e) => {
    if (!drag) return;
    const r = ov.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    rx = Math.min(sx, x);
    ry = Math.min(sy, y);
    rw = Math.abs(x - sx);
    rh = Math.abs(y - sy);
    clampRect();
    paintOverlay();
  });
  ov.addEventListener("mouseup", () => {
    if (!drag) return;
    drag = false;
    clampRect();
    crops.set(page0, { nx: rx / bg.width, ny: ry / bg.height, nw: rw / bg.width, nh: rh / bg.height });
    paintOverlay();
  });

  async function loadPageCanvas() {
    if (!pdfBytes) return;
    const p = page0 + 1;
    await jpegThumbToCanvas(PdfJs, pdfBytes, p, bg, 0.55, Math.min(720, previewHost?.clientWidth || 720));
    ov.width = bg.width;
    ov.height = bg.height;
    lbl.textContent = `Page ${p} / ${pageCount}`;
    let c = crops.get(page0);
    if (!c || c.nw <= 0 || c.nh <= 0) {
      c = { nx: 0, ny: 0, nw: 1, nh: 1 };
      crops.set(page0, c);
    }
    rx = c.nx * bg.width;
    ry = c.ny * bg.height;
    rw = c.nw * bg.width;
    rh = c.nh * bg.height;
    paintOverlay();
  }

  fileInp.addEventListener("change", async () => {
    const f = fileInp.files?.[0];
    if (!f) return;
    pdfBytes = new Uint8Array(await f.arrayBuffer());
    pageCount = await PdfJs.getPdfPageCount(pdfBytes);
    page0 = 0;
    crops.clear();
    confirmed = false;
    goButton.disabled = true;
    await loadPageCanvas();
  });

  btnPrev.addEventListener("click", async () => {
    page0 = Math.max(0, page0 - 1);
    await loadPageCanvas();
  });
  btnNext.addEventListener("click", async () => {
    page0 = Math.min(pageCount - 1, page0 + 1);
    await loadPageCanvas();
  });
  btnSkip.addEventListener("click", async () => {
    crops.set(page0, { nx: 0, ny: 0, nw: 1, nh: 1 });
    await loadPageCanvas();
  });

  btnPreviewDlg.addEventListener("click", () => {
    const cv = /** @type {HTMLCanvasElement} */ (dlg.querySelector("#dlgCv"));
    const cr = crops.get(page0) || { nx: 0, ny: 0, nw: 1, nh: 1 };
    const sx0 = cr.nx * bg.width;
    const sy0 = cr.ny * bg.height;
    const sw0 = cr.nw * bg.width;
    const sh0 = cr.nh * bg.height;
    cv.width = sw0;
    cv.height = sh0;
    cv.getContext("2d")?.drawImage(bg, sx0, sy0, sw0, sh0, 0, 0, sw0, sh0);
    dlg.showModal();
  });

  btnConfirm.addEventListener("click", () => {
    if (!pdfBytes) return;
    confirmed = true;
    goButton.disabled = false;
  });

  return {
    async run() {
      const { PDFDocument } = getPdfLib();
      if (!pdfBytes) throw new Error("Pick a PDF.");
      if (!confirmed) throw new Error("Confirm crops and enable download.");
      const src = await PDFDocument.load(pdfBytes);
      const pages = src.getPages();
      for (let i = 0; i < pages.length; i++) {
        const cr = crops.get(i) || { nx: 0, ny: 0, nw: 1, nh: 1 };
        const page = pages[i];
        const { width: PW, height: PH } = page.getSize();
        const x = cr.nx * PW;
        const y = (1 - cr.ny - cr.nh) * PH;
        const w = cr.nw * PW;
        const h = cr.nh * PH;
        page.setCropBox(x, y, w, h);
      }
      downloadBlob(await src.save(), "cropped.pdf", "application/pdf");
    },
    teardown() {
      dlg.remove();
    },
  };
}

/** @param {InteractiveCtx} ctx */
export function setupAnnotatorPdfTool(ctx) {
  const { form, goButton, getPdfLib, downloadBlob, PdfJs, previewHost, openPdfPreview } = ctx;
  let pdfBytes = /** @type {Uint8Array | null} */ (null);
  let pageCount = 0;
  let page0 = 0;
  /** @type {{ kind: string; p0: number; a: number; b: number; c?: number; d?: number; t?: string; pts?: { a: number; b: number }[] }[]} */
  const ops = [];

  const modes = [
    ["highlight", "Highlight"],
    ["underline", "Underline"],
    ["strike", "Strikethrough"],
    ["draw", "Freehand"],
    ["note", "Sticky note"],
    ["rect", "Rectangle"],
    ["stamp", "Stamp"],
  ];

  const root = el("div", "row");
  root.innerHTML = `<label>PDF</label><input type="file" name="pdf" accept="application/pdf" />`;
  const fileInp = /** @type {HTMLInputElement} */ (root.querySelector('input[type="file"]'));

  const modeRow = el("div", "row");
  modeRow.appendChild(el("label", "", "Markup mode"));
  const sel = el("select", "w-full rounded-xl border px-3 py-2 text-sm");
  for (const [v, lab] of modes) {
    const o = el("option", "", lab);
    o.value = v;
    sel.appendChild(o);
  }
  modeRow.appendChild(sel);

  const stampRow = el("div", "row");
  stampRow.appendChild(el("label", "", "Stamp text"));
  const stampSel = el("select", "w-full rounded-xl border px-3 py-2 text-sm");
  ["APPROVED", "REJECTED", "DRAFT", "REVIEW"].forEach((t) => {
    const o = el("option", "", t);
    o.value = t;
    stampSel.appendChild(o);
  });
  stampRow.appendChild(stampSel);

  const nav = el("div", "tool-actions !mb-2");
  const btnPrev = toolBtn("← Prev");
  const btnNext = toolBtn("Next →");
  const lbl = el("span", "text-sm font-semibold", "");
  nav.append(btnPrev, lbl, btnNext);

  const stageWrap = el("div", "annotator-stage-host preview-page-viewport");
  const stage = el("div", "annotator-stage relative flex h-full w-full max-h-full max-w-full items-center justify-center overflow-hidden");
  const bg = /** @type {HTMLCanvasElement} */ (document.createElement("canvas"));
  const ink = /** @type {HTMLCanvasElement} */ (document.createElement("canvas"));
  ink.style.cssText = "position:absolute;left:0;top:0;pointer-events:auto";
  stage.appendChild(bg);
  stage.appendChild(ink);
  stageWrap.appendChild(stage);

  const prevRow = el("div", "tool-actions");
  const btnPreviewPop = toolBtn("Preview annotated PDF", "primary");
  prevRow.appendChild(btnPreviewPop);

  const note = el("p", "merge-pdf-hint");
  note.textContent =
    "Tools and page nav stay on the left; draw on the large page in the preview column. Popup preview shows the flattened export.";

  form.appendChild(root);
  form.appendChild(modeRow);
  form.appendChild(stampRow);
  form.appendChild(nav);
  form.appendChild(prevRow);
  form.appendChild(note);

  if (previewHost) {
    previewHost.innerHTML = "";
    previewHost.appendChild(stageWrap);
  } else {
    form.appendChild(stageWrap);
  }

  goButton.textContent = "Download annotated PDF";

  let drawing = false;
  let ax = 0,
    ay = 0;
  /** @type {{ p0: number; pts: { a: number; b: number }[] } | null} */
  let liveStroke = null;

  function toNorm(x, y) {
    return { nx: x / bg.width, ny: y / bg.height };
  }

  ink.addEventListener("mousedown", (e) => {
    const r = ink.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const m = sel.value;
    if (m === "note") {
      const t = prompt("Note text:", "Note");
      if (!t) return;
      const { nx, ny } = toNorm(x, y);
      ops.push({ kind: "note", p0: page0, a: nx, b: ny, t });
      redrawInk();
      return;
    }
    if (m === "stamp") {
      const { nx, ny } = toNorm(x, y);
      ops.push({ kind: "stamp", p0: page0, a: nx, b: ny, t: stampSel.value });
      redrawInk();
      return;
    }
    drawing = true;
    ax = x;
    ay = y;
    if (m === "draw") {
      liveStroke = { p0: page0, pts: [{ a: x / bg.width, b: y / bg.height }] };
      const ctx = ink.getContext("2d");
      ctx?.beginPath();
      ctx?.moveTo(x, y);
    }
  });

  ink.addEventListener("mousemove", (e) => {
    if (!drawing) return;
    const r = ink.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const m = sel.value;
    const ctx = ink.getContext("2d");
    if (!ctx) return;
    if (m === "draw" && liveStroke) {
      liveStroke.pts.push({ a: x / bg.width, b: y / bg.height });
      ctx.strokeStyle = "#c026d3";
      ctx.lineWidth = 2.5;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x, y);
      return;
    }
    ctx.clearRect(0, 0, ink.width, ink.height);
    replayForPage();
    const x1 = Math.min(ax, x);
    const y1 = Math.min(ay, y);
    const w = Math.abs(x - ax);
    const h = Math.abs(y - ay);
    ctx.strokeStyle = "#7c3aed";
    ctx.lineWidth = 2;
    if (m === "highlight") {
      ctx.fillStyle = "rgba(250, 204, 21, 0.35)";
      ctx.fillRect(x1, y1, w, Math.max(h, 14));
    } else if (m === "rect") {
      ctx.strokeRect(x1, y1, w, h);
    } else if (m === "underline") {
      ctx.beginPath();
      ctx.moveTo(x1, ay);
      ctx.lineTo(x1 + w, ay);
      ctx.stroke();
    } else if (m === "strike") {
      const ym = y1 + h / 2;
      ctx.beginPath();
      ctx.moveTo(x1, ym);
      ctx.lineTo(x1 + w, ym);
      ctx.stroke();
    }
  });

  ink.addEventListener("mouseup", (e) => {
    if (!drawing) return;
    const m = sel.value;
    const r = ink.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    drawing = false;
    if (m === "draw") {
      if (liveStroke && liveStroke.pts.length > 1)
        ops.push({ kind: "draw", p0: page0, pts: liveStroke.pts.map((p) => ({ a: p.a, b: p.b })) });
      liveStroke = null;
      redrawInk();
      return;
    }
    const x1 = Math.min(ax, x) / bg.width;
    const y1 = Math.min(ay, y) / bg.height;
    const w = Math.abs(x - ax) / bg.width;
    const h = Math.abs(y - ay) / bg.height;
    if (m === "underline") {
      const xL = Math.min(ax, x),
        xR = Math.max(ax, x);
      const ayN = ay / bg.height;
      if (Math.abs(xR - xL) > 2)
        ops.push({ kind: "underline", p0: page0, a: xL / bg.width, b: ayN, c: (xR - xL) / bg.width });
    } else if (m === "strike") {
      const xL = Math.min(ax, x),
        xR = Math.max(ax, x);
      const yT = Math.min(ay, y),
        yB = Math.max(ay, y);
      if (Math.abs(xR - xL) > 2 && Math.abs(yB - yT) > 2)
        ops.push({
          kind: "strike",
          p0: page0,
          a: xL / bg.width,
          b: yT / bg.height,
          c: (xR - xL) / bg.width,
          d: (yB - yT) / bg.height,
        });
    } else {
      if (w < 0.002 && h < 0.01) return;
      ops.push({ kind: m, p0: page0, a: x1, b: y1, c: w, d: h });
    }
    redrawInk();
  });

  function replayForPage() {
    const ctx = ink.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, ink.width, ink.height);
    const bw = bg.width;
    const bh = bg.height;
    for (const o of ops) {
      if (o.p0 !== page0) continue;
      if (o.kind === "highlight" && o.c != null && o.d != null) {
        ctx.fillStyle = "rgba(250, 204, 21, 0.35)";
        ctx.fillRect(o.a * bw, o.b * bh, o.c * bw, Math.max(o.d * bh, 8));
      }
      if (o.kind === "rect" && o.c != null && o.d != null) {
        ctx.strokeStyle = "#7c3aed";
        ctx.lineWidth = 2;
        ctx.strokeRect(o.a * bw, o.b * bh, o.c * bw, o.d * bh);
      }
      if (o.kind === "underline" && o.c != null) {
        ctx.strokeStyle = "#1d4ed8";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(o.a * bw, o.b * bh);
        ctx.lineTo((o.a + o.c) * bw, o.b * bh);
        ctx.stroke();
      }
      if (o.kind === "strike" && o.c != null && o.d != null) {
        ctx.strokeStyle = "#b91c1c";
        ctx.lineWidth = 2;
        const ym = (o.b + o.d / 2) * bh;
        ctx.beginPath();
        ctx.moveTo(o.a * bw, ym);
        ctx.lineTo((o.a + o.c) * bw, ym);
        ctx.stroke();
      }
      if (o.kind === "draw" && o.pts?.length) {
        ctx.strokeStyle = "#c026d3";
        ctx.lineWidth = 2.5;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        o.pts.forEach((p, i) => {
          const px = p.a * bw;
          const py = p.b * bh;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();
      }
      if (o.kind === "note" && o.t) {
        ctx.fillStyle = "rgba(254, 243, 199, 0.95)";
        const px = o.a * bw;
        const py = o.b * bh;
        ctx.fillRect(px, py, Math.min(160, bw - px), 48);
        ctx.fillStyle = "#422006";
        ctx.font = "12px system-ui";
        ctx.fillText(o.t.slice(0, 40), px + 6, py + 28);
      }
      if (o.kind === "stamp" && o.t) {
        ctx.save();
        ctx.translate(o.a * bw, o.b * bh);
        ctx.rotate(-0.25);
        ctx.font = "bold 18px system-ui";
        ctx.fillStyle = o.t === "REJECTED" ? "#b91c1c" : "#15803d";
        ctx.fillText(o.t, 0, 0);
        ctx.restore();
      }
    }
  }

  function redrawInk() {
    replayForPage();
  }

  async function loadPage() {
    if (!pdfBytes) return;
    const p = page0 + 1;
    const hostW = previewHost?.clientWidth || 640;
    const hostH = previewHost?.clientHeight || 720;
    const panelW = Math.min(1200, Math.max(320, hostW - 16));
    const panelH = Math.min(1600, Math.max(400, hostH - 56));
    await jpegThumbToCanvas(PdfJs, pdfBytes, p, bg, 0.95, panelW, panelH);
    ink.width = bg.width;
    ink.height = bg.height;
    lbl.textContent = `Page ${p} / ${pageCount}`;
    redrawInk();
  }

  btnPreviewPop.addEventListener("click", async () => {
    try {
      const b = await buildAnnotatedPdfBytes();
      if (openPdfPreview) await openPdfPreview(b, "Annotated PDF (preview)");
      else alert("Popup preview is not available.");
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
    }
  });

  fileInp.addEventListener("change", async () => {
    const f = fileInp.files?.[0];
    if (!f) return;
    pdfBytes = new Uint8Array(await f.arrayBuffer());
    pageCount = await PdfJs.getPdfPageCount(pdfBytes);
    page0 = 0;
    ops.length = 0;
    await loadPage();
  });

  btnPrev.addEventListener("click", async () => {
    page0 = Math.max(0, page0 - 1);
    await loadPage();
  });
  btnNext.addEventListener("click", async () => {
    page0 = Math.min(pageCount - 1, page0 + 1);
    await loadPage();
  });

  async function buildAnnotatedPdfBytes() {
    const { PDFDocument } = getPdfLib();
    if (!pdfBytes) throw new Error("Pick a PDF.");
    const src = await PDFDocument.load(pdfBytes);
    const n = src.getPageCount();
    const out = await PDFDocument.create();
    const sc = 2.2;
    for (let pi = 0; pi < n; pi++) {
      const pageOps = ops.filter((o) => o.p0 === pi);
      if (!pageOps.length) {
        const [copied] = await out.copyPages(src, [pi]);
        out.addPage(copied);
        continue;
      }
      const merged = document.createElement("canvas");
      const blob = await PdfJs.renderPageToJpegBlob(pdfBytes, pi + 1, sc, 0.9);
      const bm = await createImageBitmap(blob);
      merged.width = bm.width;
      merged.height = bm.height;
      const mx = merged.getContext("2d");
      if (!mx) {
        bm.close();
        continue;
      }
      mx.drawImage(bm, 0, 0);
      const ink2 = document.createElement("canvas");
      ink2.width = merged.width;
      ink2.height = merged.height;
      const ix = ink2.getContext("2d");
      if (!ix) {
        bm.close();
        continue;
      }
      for (const o of pageOps) {
        const x = o.a * merged.width;
        const y = o.b * merged.height;
        if (o.kind === "highlight" && o.c != null && o.d != null) {
          ix.fillStyle = "rgba(250, 204, 21, 0.4)";
          ix.fillRect(o.a * merged.width, o.b * merged.height, o.c * merged.width, Math.max(o.d * merged.height, 8));
        }
        if (o.kind === "underline" && o.c != null) {
          ix.strokeStyle = "#1d4ed8";
          ix.lineWidth = 3;
          ix.beginPath();
          ix.moveTo(o.a * merged.width, o.b * merged.height);
          ix.lineTo((o.a + o.c) * merged.width, o.b * merged.height);
          ix.stroke();
        }
        if (o.kind === "strike" && o.c != null && o.d != null) {
          ix.strokeStyle = "#b91c1c";
          ix.lineWidth = 2;
          const ym = (o.b + o.d / 2) * merged.height;
          ix.beginPath();
          ix.moveTo(o.a * merged.width, ym);
          ix.lineTo((o.a + o.c) * merged.width, ym);
          ix.stroke();
        }
        if (o.kind === "rect" && o.c != null && o.d != null) {
          ix.strokeStyle = "#7c3aed";
          ix.lineWidth = 2;
          ix.strokeRect(o.a * merged.width, o.b * merged.height, o.c * merged.width, o.d * merged.height);
        }
        if (o.kind === "draw" && o.pts?.length) {
          ix.strokeStyle = "#c026d3";
          ix.lineWidth = 2.5;
          ix.lineCap = "round";
          ix.lineJoin = "round";
          ix.beginPath();
          o.pts.forEach((p, i) => {
            const px = p.a * merged.width;
            const py = p.b * merged.height;
            if (i === 0) ix.moveTo(px, py);
            else ix.lineTo(px, py);
          });
          ix.stroke();
        }
        if (o.kind === "note" && o.t) {
          ix.fillStyle = "rgba(254, 243, 199, 0.95)";
          ix.fillRect(x, y, 200, 40);
          ix.fillStyle = "#422006";
          ix.font = "14px sans-serif";
          ix.fillText(o.t, x + 6, y + 26);
        }
        if (o.kind === "stamp" && o.t) {
          ix.save();
          ix.translate(x, y);
          ix.rotate(-0.25);
          ix.font = "bold 22px sans-serif";
          ix.fillStyle = o.t === "REJECTED" ? "#b91c1c" : "#15803d";
          ix.fillText(o.t, 0, 0);
          ix.restore();
        }
      }
      mx.drawImage(ink2, 0, 0);
      bm.close();
      const pngB = await new Promise((res) => merged.toBlob(res, "image/png"));
      const pngBytes = new Uint8Array(await pngB.arrayBuffer());
      const embedded = await out.embedPng(pngBytes);
      const pg = out.addPage([embedded.width, embedded.height]);
      pg.drawImage(embedded, { x: 0, y: 0, width: embedded.width, height: embedded.height });
    }
    return new Uint8Array(await out.save());
  }

  return {
    async run() {
      downloadBlob(await buildAnnotatedPdfBytes(), "annotated.pdf", "application/pdf");
    },
    teardown() {
      stageWrap.remove();
    },
  };
}
