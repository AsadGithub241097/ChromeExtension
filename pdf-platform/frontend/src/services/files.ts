import { apiBase, apiFetch, apiJson } from "./api";

export type StoredFile = {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt?: string;
};

export async function uploadFile(file: File, token: string, onProgress?: (p: number) => void) {
  const form = new FormData();
  form.append("file", file);
  return new Promise<StoredFile>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const base = apiBase();
    xhr.open("POST", `${base}/files/upload`);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) onProgress(Math.round((ev.loaded / ev.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as StoredFile);
        } catch (e) {
          reject(e);
        }
      } else {
        reject(new Error(xhr.responseText || xhr.statusText));
      }
    };
    xhr.onerror = () => reject(new Error("Network error"));
    xhr.send(form);
  });
}

export async function listFiles(token: string) {
  return apiJson<{ items: StoredFile[] }>("/files", { token, method: "GET" });
}

export async function mergePdfs(fileIds: string[], outputName: string | undefined, token: string) {
  const res = await apiFetch("/pdf/merge", {
    method: "POST",
    token,
    body: JSON.stringify({ fileIds, outputName }),
  });
  if (!res.ok) throw new Error(await res.text());
  const blob = await res.blob();
  const cd = res.headers.get("Content-Disposition");
  let filename = "merged.pdf";
  const m = cd?.match(/filename\*?=(?:UTF-8'')?["']?([^"';]+)/i);
  if (m?.[1]) filename = decodeURIComponent(m[1]);
  return { blob, filename };
}

export async function splitPdf(
  fileId: string,
  ranges: { start: number; end: number }[],
  baseName: string | undefined,
  token: string,
) {
  const res = await apiFetch("/pdf/split", {
    method: "POST",
    token,
    body: JSON.stringify({ fileId, ranges, baseName }),
  });
  if (!res.ok) throw new Error(await res.text());
  const blob = await res.blob();
  const cd = res.headers.get("Content-Disposition");
  let filename = blob.type === "application/zip" ? "split-parts.zip" : "split.pdf";
  const m = cd?.match(/filename\*?=(?:UTF-8'')?["']?([^"';]+)/i);
  if (m?.[1]) filename = decodeURIComponent(m[1]);
  return { blob, filename };
}
