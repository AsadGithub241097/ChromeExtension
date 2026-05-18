/** PDF.js helpers (MV3 extension page; worker on extension origin). */
export async function getPdfjs() {
  const pdfjsLib = await import(chrome.runtime.getURL("vendor/pdf.mjs"));
  pdfjsLib.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL("vendor/pdf.worker.mjs");
  return pdfjsLib;
}

/**
 * PDF.js may transfer the underlying ArrayBuffer to a worker, which detaches it.
 * Always pass a copy into getDocument so callers can reuse their original bytes.
 */
export function copyPdfDataForPdfjs(bytes) {
  return new Uint8Array(bytes);
}

/** Render an already-loaded pdf.js page to JPEG (no document load). */
export async function renderPdfJsPageToJpegBlob(page, scale = 2, quality = 0.9) {
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const ctx = canvas.getContext("2d");
  await page.render({ canvasContext: ctx, viewport }).promise;
  const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", quality));
  if (!blob) throw new Error("Could not encode JPEG.");
  return blob;
}

/** Extract printable text (layout not preserved). */
export async function extractTextFromPdfBytes(bytes) {
  const pdfjs = await getPdfjs();
  const pdf = await pdfjs.getDocument({ data: copyPdfDataForPdfjs(bytes) }).promise;
  try {
    const parts = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const tc = await page.getTextContent();
      const line = tc.items.map((it) => ("str" in it ? it.str : "")).join(" ");
      parts.push(`--- Page ${i} ---\n${line}`);
    }
    return parts.join("\n\n").trim();
  } finally {
    await pdf.destroy();
  }
}

/** Render one page to JPEG blob. */
export async function renderPageToJpegBlob(bytes, pageNum1Based, scale = 2, quality = 0.9) {
  const pdfjs = await getPdfjs();
  const pdf = await pdfjs.getDocument({ data: copyPdfDataForPdfjs(bytes) }).promise;
  try {
    if (pageNum1Based < 1 || pageNum1Based > pdf.numPages) {
      throw new Error(`Page ${pageNum1Based} out of range (1–${pdf.numPages}).`);
    }
    const page = await pdf.getPage(pageNum1Based);
    return await renderPdfJsPageToJpegBlob(page, scale, quality);
  } finally {
    await pdf.destroy();
  }
}

export async function getPdfPageCount(bytes) {
  const pdfjs = await getPdfjs();
  const pdf = await pdfjs.getDocument({ data: copyPdfDataForPdfjs(bytes) }).promise;
  try {
    return pdf.numPages;
  } finally {
    await pdf.destroy();
  }
}
