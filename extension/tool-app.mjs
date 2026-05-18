/**
 * Full tool shell: maps every pdf_features_spec id to a runnable flow (local-only; no cloud AI).
 * Some flows are “best effort” in-browser (layout fidelity ≠ desktop Acrobat).
 */
import * as PdfJs from "./lib/pdfjs.mjs";
import { encryptPDF } from "./lib/pdf-encrypt-lite.mjs";
import { mountPdfReaderUi } from "./lib/pdf-reader-ui.mjs";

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
  const ui = formFactory($title, $subtitle, $note, $form, $go);

  let mergePdfController = null;
  let pdfReaderTeardown = null;

  async function runMergePdfFromUi() {
    if (!mergePdfController) throw new Error("Merge UI not ready.");
    await mergePdfController.runMerge();
  }

  function setupMergePdfUi() {
    const row = document.createElement("div");
    row.className = "row merge-pdf-toolbar";
    const lbl = document.createElement("label");
    lbl.textContent = "PDFs to merge";
    const actions = document.createElement("div");
    actions.className = "merge-pdf-actions";
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "merge-pdf-add";
    addBtn.title = "Add PDF files";
    addBtn.setAttribute("aria-label", "Add PDF files");
    addBtn.innerHTML =
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
    const hint = document.createElement("span");
    hint.className = "merge-pdf-hint";
    hint.textContent =
      "Add PDFs in one go or one-by-one. Drag thumbnails to reorder and mix pages from any file.";
    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.className = "merge-pdf-file-input hidden";
    fileInput.accept = "application/pdf,.pdf";
    fileInput.multiple = true;
    actions.appendChild(addBtn);
    actions.appendChild(hint);
    row.appendChild(lbl);
    row.appendChild(actions);
    row.appendChild(fileInput);
    $form.appendChild(row);

    const strip = document.createElement("div");
    strip.className = "merge-pdf-strip";
    strip.innerHTML = '<p class="merge-pdf-empty">No PDFs yet — tap + to add files.</p>';
    $form.appendChild(strip);

    /** @type {{ bytes: Uint8Array, name: string, pageCount: number }[]} */
    const sources = [];
    /** @type {{ si: number, pi: number }[]} */
    let order = [];
    let stripGen = 0;

    addBtn.addEventListener("click", () => fileInput.click());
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
      const maxW = 92;
      const w = Math.min(maxW, bm.width);
      const h = Math.round(w * (bm.height / bm.width));
      canvas.width = w;
      canvas.height = h;
      canvas.getContext("2d").drawImage(bm, 0, 0, w, h);
      bm.close();
    }

    async function renderStrip() {
      const myGen = ++stripGen;
      strip.innerHTML = "";

      if (order.length === 0) {
        strip.innerHTML = '<p class="merge-pdf-empty">No PDFs yet — tap + to add files.</p>';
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
        strip.appendChild(wrap);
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
      wireDragDrop(strip, myGen);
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
          const [item] = order.splice(from, 1);
          order.splice(to, 0, item);
          renderStrip();
        });
      });
    }

    return {
      async runMerge() {
        if (sources.length === 0) throw new Error("Add at least one PDF with +.");
        if (order.length === 0) throw new Error("No pages to merge.");
        const { PDFDocument } = pl();
        $status.textContent = "Loading PDFs…";
        const docs = await Promise.all(sources.map((s) => PDFDocument.load(s.bytes)));
        const out = await PDFDocument.create();
        let i = 0;
        for (const { si, pi } of order) {
          i++;
          $status.textContent = `Merging page ${i} / ${order.length}…`;
          const [p] = await out.copyPages(docs[si], [pi]);
          out.addPage(p);
        }
        $status.textContent = "";
        downloadBlob(await out.save(), "merged.pdf", "application/pdf");
      },
    };
  }

  async function runSplitRange() {
    const { PDFDocument } = pl();
    const file = ui.getInput("pdf").files[0];
    if (!file) throw new Error("Pick a PDF.");
    const mode = ui.getInput("splitmode").value;
    const src = await PDFDocument.load(await file.arrayBuffer());
    const n = src.getPageCount();
    if (mode === "each") {
      for (let i = 0; i < n; i++) {
        const out = await PDFDocument.create();
        const [c] = await out.copyPages(src, [i]);
        out.addPage(c);
        downloadBlob(await out.save(), `page-${i + 1}.pdf`, "application/pdf");
        await new Promise((r) => setTimeout(r, 100));
      }
      return;
    }
    const ranges = String(ui.getInput("ranges").value)
      .split(/[\n;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    let part = 1;
    for (const r of ranges) {
      const pages = parsePageList(r.replace(/\s/g, "")).filter((p) => p <= n);
      if (!pages.length) continue;
      const out = await PDFDocument.create();
      const idx = pages.map((p) => p - 1);
      const copied = await out.copyPages(src, idx);
      copied.forEach((p) => out.addPage(p));
      downloadBlob(await out.save(), `part-${part++}.pdf`, "application/pdf");
      await new Promise((res) => setTimeout(res, 120));
    }
  }

  async function runRotateAdv() {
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
    downloadBlob(await src.save(), "rotated.pdf", "application/pdf");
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

  async function runEditImage() {
    const { PDFDocument } = pl();
    const pdfF = ui.getInput("pdf").files[0];
    const imgF = ui.getInput("img").files[0];
    if (!pdfF || !imgF) throw new Error("Pick PDF and image.");
    const buf = await imgF.arrayBuffer();
    const src = await PDFDocument.load(await pdfF.arrayBuffer());
    const page = src.getPage(parseInt(ui.getInput("epage").value, 10) - 1 || 0);
    let im = imgF.name.toLowerCase().endsWith(".png")
      ? await src.embedPng(buf)
      : await src.embedJpg(buf);
    const x = parseFloat(ui.getInput("ex").value) || 72;
    const y = parseFloat(ui.getInput("ey").value) || 72;
    const w = parseFloat(ui.getInput("ew").value) || im.width * 0.5;
    const h = (im.height / im.width) * w;
    page.drawImage(im, { x, y, width: w, height: h });
    downloadBlob(await src.save(), "edited-image.pdf", "application/pdf");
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
      subtitle: "Add PDFs with + (batch or one-by-one). Drag page thumbnails to reorder and mix pages across files.",
      setup() {
        mergePdfController = setupMergePdfUi();
      },
      run: runMergePdfFromUi,
    },
    "split-pdf": {
      title: "Split PDF",
      subtitle: "Every page, or ranges per line (1-3, 5, 8-10).",
      setup() {
        ui.addFileRow("PDF", ".pdf", false, "pdf");
        ui.addSelectRow("Mode", "splitmode", [
          { value: "each", label: "One PDF per page" },
          { value: "range", label: "Ranges → multiple PDFs" },
        ]);
        ui.addTextAreaRow("Ranges (one group per line)", "ranges", "1-3\n5-7");
      },
      run: runSplitRange,
    },
    "rotate-pdf": {
      title: "Rotate PDF",
      subtitle: "All pages same angle, or per-page map.",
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
      },
      run: runRotateAdv,
    },
    "delete-pdf-pages": {
      title: "Delete PDF pages",
      setup() {
        ui.addFileRow("PDF", ".pdf", false, "pdf");
        ui.addTextRow("Remove", "pages", "2,5-7");
      },
      run: async () => {
        const { PDFDocument } = pl();
        const file = ui.getInput("pdf").files[0];
        const remove = new Set(parsePageList(ui.getInput("pages").value));
        const src = await PDFDocument.load(await file.arrayBuffer());
        const n = src.getPageCount();
        const keep = [...Array(n)].map((_, i) => i).filter((i) => !remove.has(i + 1));
        if (!keep.length) throw new Error("Cannot remove all.");
        const out = await PDFDocument.create();
        (await out.copyPages(src, keep)).forEach((p) => out.addPage(p));
        downloadBlob(await out.save(), "deleted.pdf", "application/pdf");
      },
    },
    "extract-pdf-pages": {
      title: "Extract PDF pages",
      setup() {
        ui.addFileRow("PDF", ".pdf", false, "pdf");
        ui.addTextRow("Keep", "pages", "1-3,8");
      },
      run: async () => {
        const { PDFDocument } = pl();
        const file = ui.getInput("pdf").files[0];
        const pick = new Set(parsePageList(ui.getInput("pages").value));
        const src = await PDFDocument.load(await file.arrayBuffer());
        const n = src.getPageCount();
        const idx = [...pick].filter((p) => p <= n).map((p) => p - 1);
        const out = await PDFDocument.create();
        (await out.copyPages(src, idx)).forEach((p) => out.addPage(p));
        downloadBlob(await out.save(), "extracted.pdf", "application/pdf");
      },
    },
    "organize-pdf": {
      title: "Organize PDF",
      subtitle: "Comma list or visual board.",
      setup() {
        ui.addFileRow("PDF", ".pdf", false, "pdf");
        ui.addTextRow("New order", "order", "3,1,2");
        const a = document.createElement("a");
        a.href = "organize.html";
        a.textContent = "Open drag-and-drop organizer";
        a.className = "row";
        $form.appendChild(a);
      },
      run: async () => {
        const { PDFDocument } = pl();
        const file = ui.getInput("pdf").files[0];
        const src = await PDFDocument.load(await file.arrayBuffer());
        const order = parseOrder(ui.getInput("order").value, src.getPageCount());
        const out = await PDFDocument.create();
        (await out.copyPages(src, order)).forEach((p) => out.addPage(p));
        downloadBlob(await out.save(), "reordered.pdf", "application/pdf");
      },
    },
    "edit-pdf": {
      title: "Edit PDF (image overlay)",
      subtitle: "Place a PNG/JPEG on a chosen page.",
      setup() {
        ui.addFileRow("PDF", ".pdf", false, "pdf");
        ui.addFileRow("Image", "image/png,image/jpeg", false, "img");
        ui.addTextRow("Page", "epage", "1");
        ui.addTextRow("X", "ex", "72");
        ui.addTextRow("Y", "ey", "72");
        ui.addTextRow("Width", "ew", "200");
      },
      run: runEditImage,
    },
    "pdf-annotator": {
      title: "PDF annotator",
      subtitle: "Load a page into the stack, draw on the dashed overlay, then Run.",
      setup() {
        ui.addFileRow("PDF", ".pdf", false, "pdf");
        ui.addTextRow("Page #", "apage", "1");
        ui.addTextRow("Render scale", "ascale", "2");
        const load = document.createElement("button");
        load.type = "button";
        load.textContent = "Load page into canvas";
        load.onclick = async () => {
          const file = ui.getInput("pdf").files[0];
          if (!file) return;
          const bytes = await file.arrayBuffer();
          const pn = parseInt(ui.getInput("apage").value, 10) || 1;
          const sc = parseFloat(ui.getInput("ascale").value) || 2;
          const blob = await PdfJs.renderPageToJpegBlob(bytes, pn, sc, 0.92);
          const bm = await createImageBitmap(blob);
          const bg = document.getElementById("bg");
          const ink = document.getElementById("ink");
          const w = Math.min(880, bm.width);
          const h = Math.round(w * (bm.height / bm.width));
          bg.width = ink.width = w;
          bg.height = ink.height = h;
          bg.getContext("2d").drawImage(bm, 0, 0, w, h);
          ink.getContext("2d").clearRect(0, 0, w, h);
        };
        $form.appendChild(load);
        const box = document.createElement("div");
        box.className = "row";
        box.style.cssText = "position:relative;width:fit-content;";
        box.innerHTML =
          '<canvas id="bg" style="display:block;border:1px solid #444"></canvas><canvas id="ink" style="position:absolute;left:0;top:0;border:1px dashed #666;pointer-events:auto"></canvas>';
        $form.appendChild(box);
        const inkEl = () => document.getElementById("ink");
        let drawing = false;
        let lx = 0,
          ly = 0;
        box.addEventListener("mousedown", (e) => {
          const ink = inkEl();
          if (!ink.width) return;
          const r = ink.getBoundingClientRect();
          drawing = true;
          lx = e.clientX - r.left;
          ly = e.clientY - r.top;
          const ctx = ink.getContext("2d");
          ctx.beginPath();
          ctx.moveTo(lx, ly);
        });
        box.addEventListener("mouseup", () => (drawing = false));
        box.addEventListener("mousemove", (e) => {
          if (!drawing) return;
          const ink = inkEl();
          const r = ink.getBoundingClientRect();
          const ctx = ink.getContext("2d");
          ctx.strokeStyle = "#d40000";
          ctx.lineWidth = 3;
          ctx.lineCap = "round";
          const x = e.clientX - r.left;
          const y = e.clientY - r.top;
          ctx.lineTo(x, y);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(x, y);
        });
      },
      run: async () => {
        const { PDFDocument } = pl();
        const file = ui.getInput("pdf").files[0];
        const bg = document.getElementById("bg");
        const ink = document.getElementById("ink");
        if (!file || !bg?.width) throw new Error('Click "Load page into canvas" first.');
        const merged = document.createElement("canvas");
        merged.width = bg.width;
        merged.height = bg.height;
        const m = merged.getContext("2d");
        m.drawImage(bg, 0, 0);
        m.drawImage(ink, 0, 0);
        const pngBlob = await new Promise((res) => merged.toBlob(res, "image/png"));
        const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
        const src = await PDFDocument.load(await file.arrayBuffer());
        const n = src.getPageCount();
        const p0 = (parseInt(ui.getInput("apage").value, 10) || 1) - 1;
        if (p0 < 0 || p0 >= n) throw new Error("Bad page #.");
        const out = await PDFDocument.create();
        const embeddedFinal = await out.embedPng(pngBytes);
        for (let i = 0; i < p0; i++) {
          const [c] = await out.copyPages(src, [i]);
          out.addPage(c);
        }
        const newPage = out.addPage([embeddedFinal.width, embeddedFinal.height]);
        newPage.drawImage(embeddedFinal, { x: 0, y: 0, width: embeddedFinal.width, height: embeddedFinal.height });
        for (let i = p0 + 1; i < n; i++) {
          const [c] = await out.copyPages(src, [i]);
          out.addPage(c);
        }
        downloadBlob(await out.save(), "annotated.pdf", "application/pdf");
      },
    },
    "pdf-reader": {
      title: "PDF reader",
      subtitle: "Pick a PDF below — pages render here with in-document search. No second tab.",
      setup() {
        ui.hideNote();
        $go.classList.add("hidden");
        const wrap = document.createElement("div");
        $form.appendChild(wrap);
        pdfReaderTeardown = mountPdfReaderUi(wrap, { showToolkitLink: false });
      },
      run: async () =>
        "Choose a PDF file in the reader above. Use search to highlight pages that contain your text.",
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
      setup() {
        ui.addFileRow("PDF", ".pdf", false, "pdf");
        ui.addTextRow("Trim each edge (pt)", "trim", "36");
      },
      run: async () => {
        const { PDFDocument } = pl();
        const file = ui.getInput("pdf").files[0];
        const trim = parseFloat(ui.getInput("trim").value) || 36;
        const src = await PDFDocument.load(await file.arrayBuffer());
        for (const page of src.getPages()) {
          const { width, height } = page.getSize();
          page.setCropBox(trim, trim, width - 2 * trim, height - 2 * trim);
        }
        downloadBlob(await src.save(), "cropped.pdf", "application/pdf");
      },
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
    if (pdfReaderTeardown) {
      pdfReaderTeardown();
      pdfReaderTeardown = null;
    }
    const toolId = getToolIdFromLocation();
    $status.textContent = "";

    if (!toolId) {
      $title.textContent = "PDF & document toolkit";
      $subtitle.textContent = "Select a tool from the sidebar to get started.";
      ui.hideNote();
      $form.innerHTML = "";
      $go.classList.add("hidden");
      return;
    }

    const def = TOOLS[toolId];
    if (!def) {
      $title.textContent = "Unknown tool";
      $subtitle.textContent = toolId || "Missing id";
      ui.hideNote();
      $form.innerHTML = "";
      $go.classList.add("hidden");
      return;
    }

    $title.textContent = def.title;
    $subtitle.textContent = def.subtitle || "";
    ui.hideNote();
    $form.innerHTML = "";
    $go.classList.remove("hidden");
    def.setup();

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
