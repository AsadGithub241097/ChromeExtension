import { getPdfjs } from "./lib/pdfjs.mjs";

document.getElementById("pdf").addEventListener("change", async () => {
  const f = document.getElementById("pdf").files[0];
  const strip = document.getElementById("strip");
  if (!f) return;
  const srcBytes = await f.arrayBuffer();
  strip.innerHTML = "";
  strip._bytes = srcBytes;
  const pdfjs = await getPdfjs();
  const pdf = await pdfjs.getDocument({ data: srcBytes.slice(0) }).promise;
  strip._count = pdf.numPages;

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const vp = page.getViewport({ scale: 0.25 });
    const canvas = document.createElement("canvas");
    canvas.width = vp.width;
    canvas.height = vp.height;
    await page.render({ canvasContext: canvas.getContext("2d", { alpha: false }), viewport: vp }).promise;

    const wrap = document.createElement("div");
    wrap.className = "thumb";
    wrap.draggable = true;
    wrap.dataset.index1 = String(i);
    wrap.innerHTML = `<span>Page ${i}</span>`;
    wrap.appendChild(canvas);

    wrap.addEventListener("dragstart", (e) => {
      e.dataTransfer.setData("text/plain", wrap.dataset.index1);
      wrap.classList.add("dragging");
    });
    wrap.addEventListener("dragend", () => wrap.classList.remove("dragging"));
    wrap.addEventListener("dragover", (e) => e.preventDefault());
    wrap.addEventListener("drop", (e) => {
      e.preventDefault();
      const fromSel = e.dataTransfer.getData("text/plain");
      const toSel = wrap.dataset.index1;
      const a = strip.querySelector(`[data-index1="${fromSel}"]`);
      const b = strip.querySelector(`[data-index1="${toSel}"]`);
      if (a && b && a !== b) {
        const anchor = a.nextSibling === b ? a : b;
        strip.insertBefore(a, b);
        strip.insertBefore(b, anchor === a ? b.nextSibling : a.nextSibling);
      }
    });

    strip.appendChild(wrap);
  }
});

document.getElementById("export").addEventListener("click", async () => {
  const PDFLib = window.PDFLib;
  if (!PDFLib) {
    alert("PDF library missing.");
    return;
  }
  const strip = document.getElementById("strip");
  const srcBytes = strip._bytes;
  const pageCount = strip._count;
  if (!srcBytes || !pageCount) {
    alert("Load a PDF first.");
    return;
  }
  const order = [...strip.querySelectorAll(".thumb")].map((el) => parseInt(el.dataset.index1, 10) - 1);
  if (order.length !== pageCount) {
    alert("Thumbnails missing.");
    return;
  }
  const { PDFDocument } = PDFLib;
  const src = await PDFDocument.load(srcBytes.slice(0));
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, order);
  copied.forEach((p) => out.addPage(p));
  const u8 = await out.save();
  const blob = new Blob([u8], { type: "application/pdf" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "reordered.pdf";
  a.click();
  URL.revokeObjectURL(a.href);
});

const THEME_KEY = "pdf-toolkit-theme";
document.getElementById("themeToggle")?.addEventListener("click", () => {
  const nextDark = !document.documentElement.classList.contains("dark");
  document.documentElement.classList.toggle("dark", nextDark);
  try {
    localStorage.setItem(THEME_KEY, nextDark ? "dark" : "light");
  } catch {
    /* ignore */
  }
});
