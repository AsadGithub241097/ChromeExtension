import * as PdfJs from "./pdfjs.mjs";

/**
 * @typedef {object} PageRef
 * @property {Uint8Array} bytes
 * @property {number} pageNum 1-based page in that PDF
 * @property {string} [label]
 */

/**
 * Edge-to-edge full-panel PDF preview with bottom pagination overlay.
 * @param {HTMLElement} host
 * @param {{
 *   bytes?: Uint8Array;
 *   pages?: number[];
 *   pageRefs?: PageRef[];
 *   docPageCount?: number;
 *   isStale?: () => boolean;
 * }} config
 * @returns {{ destroy: () => void; goTo: (index: number) => void }}
 */
export function mountPaginatedPdfPreview(host, config = {}) {
  const refs =
    config.pageRefs?.length
      ? config.pageRefs
      : (config.pages ?? []).map((p) => ({
          bytes: /** @type {Uint8Array} */ (config.bytes),
          pageNum: p,
          label: undefined,
        }));

  const nDoc = config.docPageCount ?? refs.length;
  let index = 0;
  let renderTask = 0;
  let destroyed = false;

  host.innerHTML = "";
  const root = el("div", "preview-paginated");

  const viewport = el("div", "preview-page-viewport");
  const canvas = /** @type {HTMLCanvasElement} */ (document.createElement("canvas"));
  canvas.className = "preview-page-canvas";
  viewport.appendChild(canvas);

  const pager = el("div", "preview-pagination");
  const caption = el("span", "preview-pager-caption", "");
  const btnFirst = pagerBtn("First");
  const btnPrev = pagerBtn("←");
  const pageInp = /** @type {HTMLInputElement} */ (document.createElement("input"));
  pageInp.type = "number";
  pageInp.min = "1";
  pageInp.className = "preview-page-input";
  const pageLbl = el("span", "preview-page-of", "");
  const btnNext = pagerBtn("→");
  const btnLast = pagerBtn("Last");
  pager.append(caption, btnFirst, btnPrev, pageInp, pageLbl, btnNext, btnLast);
  viewport.appendChild(pager);

  root.appendChild(viewport);
  host.appendChild(root);

  function stale() {
    return destroyed || config.isStale?.() === true;
  }

  function syncPager() {
    const empty = !refs.length;
    btnPrev.disabled = empty || index <= 0;
    btnNext.disabled = empty || index >= refs.length - 1;
    btnFirst.disabled = empty || index <= 0;
    btnLast.disabled = empty || index >= refs.length - 1;
    pageInp.disabled = empty;
    pageInp.max = String(Math.max(1, refs.length));
    pageInp.value = String(empty ? 1 : index + 1);
    pageLbl.textContent = empty ? "" : `of ${refs.length}`;

    if (!refs.length) {
      caption.textContent = "";
      return;
    }
    const ref = refs[index];
    const parts = [];
    if (ref.label) parts.push(ref.label);
    else if (refs.length !== nDoc) parts.push(`source p. ${ref.pageNum}`);
    caption.textContent = parts.join(" · ");
  }

  function viewportSize() {
    const pagerH = pager.offsetHeight || 48;
    const hostRect = host.getBoundingClientRect();
    const w = Math.max(200, hostRect.width - 8);
    const h = Math.max(280, hostRect.height - pagerH - 8);
    return { maxW: w, maxH: h };
  }

  async function drawCurrent() {
    if (stale()) return;
    const task = ++renderTask;

    if (!refs.length) {
      const ctx = canvas.getContext("2d");
      const { maxW, maxH } = viewportSize();
      canvas.width = Math.max(320, maxW);
      canvas.height = Math.max(120, maxH);
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
      if (ctx) {
        ctx.fillStyle = themeMutedColor();
        ctx.font = "15px system-ui";
        ctx.textAlign = "center";
        ctx.fillText("No pages to preview", canvas.width / 2, canvas.height / 2);
        ctx.textAlign = "start";
      }
      syncPager();
      return;
    }

    const { maxW, maxH } = viewportSize();
    if (maxH < 120 || maxW < 120) {
      requestAnimationFrame(() => {
        if (!stale() && task === renderTask) void drawCurrent();
      });
      return;
    }

    const { bytes, pageNum } = refs[index];

    try {
      const pdfjs = await PdfJs.getPdfjs();
      if (stale() || task !== renderTask) return;
      const pdf = await pdfjs.getDocument({ data: PdfJs.copyPdfDataForPdfjs(bytes) }).promise;
      try {
        if (stale() || task !== renderTask) return;
        const page = await pdf.getPage(pageNum);
        const vp1 = page.getViewport({ scale: 1 });
        const scale = Math.min(maxW / vp1.width, maxH / vp1.height, 4);
        const blob = await PdfJs.renderPdfJsPageToJpegBlob(page, scale, 0.92);
        if (stale() || task !== renderTask) return;
        const bm = await createImageBitmap(blob);
        canvas.width = bm.width;
        canvas.height = bm.height;
        canvas.getContext("2d")?.drawImage(bm, 0, 0);
        bm.close();
      } finally {
        await pdf.destroy();
      }
    } catch {
      if (stale() || task !== renderTask) return;
      const ctx = canvas.getContext("2d");
      canvas.width = 240;
      canvas.height = 40;
      if (ctx) {
        ctx.fillStyle = themeMutedColor();
        ctx.font = "12px system-ui";
        ctx.fillText("Preview failed", 8, 24);
      }
    }
    if (!stale() && task === renderTask) syncPager();
  }

  function scheduleDraw() {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!stale()) void drawCurrent();
      });
    });
  }

  function goTo(i) {
    if (!refs.length) return;
    index = Math.max(0, Math.min(refs.length - 1, i));
    scheduleDraw();
  }

  btnPrev.addEventListener("click", () => goTo(index - 1));
  btnNext.addEventListener("click", () => goTo(index + 1));
  btnFirst.addEventListener("click", () => goTo(0));
  btnLast.addEventListener("click", () => goTo(refs.length - 1));
  pageInp.addEventListener("change", () => {
    const v = parseInt(pageInp.value, 10);
    if (!Number.isNaN(v)) goTo(v - 1);
    else syncPager();
  });
  pageInp.addEventListener("keydown", (e) => {
    if (e.key === "Enter") pageInp.dispatchEvent(new Event("change"));
  });

  root.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") goTo(index - 1);
    if (e.key === "ArrowRight") goTo(index + 1);
  });

  const ro = new ResizeObserver(() => scheduleDraw());
  ro.observe(host);

  syncPager();
  scheduleDraw();

  return {
    destroy() {
      destroyed = true;
      renderTask++;
      ro.disconnect();
      host.innerHTML = "";
    },
    goTo,
  };
}

function themeMutedColor() {
  return document.documentElement.classList.contains("dark")
    ? "rgba(255,255,255,0.42)"
    : "#64748b";
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function pagerBtn(label) {
  const b = el("button", "preview-pager-btn");
  b.type = "button";
  b.textContent = label;
  return b;
}
