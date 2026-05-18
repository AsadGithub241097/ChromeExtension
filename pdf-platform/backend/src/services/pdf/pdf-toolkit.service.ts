import { PDFDocument } from "pdf-lib";
import { AppError } from "../../utils/errors.js";
import type { IStorageAdapter } from "../storage/storage.types.js";
import { StoredFileRepository } from "../../repositories/index.js";
import type { StoredFileDocument } from "../../models/stored-file.model.js";

/** PDF operations using pdf-lib; extend with pdf-parse, sharp, etc. per tool. */
export class PdfToolkitService {
  constructor(
    private readonly storage: IStorageAdapter,
    private readonly files = new StoredFileRepository(),
  ) {}

  async merge(userId: string, fileIdsOrdered: string[], outputName = "merged.pdf") {
    if (fileIdsOrdered.length < 2) throw new AppError("At least two PDFs required to merge", 400);
    const docs = await this.files.findManyByIdsAndUser(fileIdsOrdered, userId);
    if (docs.length !== fileIdsOrdered.length) throw new AppError("One or more files not found", 404);
    const orderMap = new Map<string, StoredFileDocument>(
      docs.map((d) => [String(d._id), d as StoredFileDocument]),
    );
    const merged = await PDFDocument.create();
    for (const id of fileIdsOrdered) {
      const meta = orderMap.get(id);
      if (!meta) throw new AppError("File order mismatch", 500);
      const bytes = await this.storage.read(meta.storageKey);
      const src = await PDFDocument.load(bytes);
      const copied = await merged.copyPages(src, src.getPageIndices());
      copied.forEach((p) => merged.addPage(p));
    }
    const out = await merged.save();
    return { buffer: Buffer.from(out), filename: outputName };
  }

  async splitByRanges(
    userId: string,
    fileId: string,
    ranges: { start: number; end: number }[],
    baseName = "split",
  ) {
    if (!ranges.length) throw new AppError("At least one page range required", 400);
    const meta = await this.files.findByIdAndUser(fileId, userId);
    if (!meta) throw new AppError("File not found", 404);
    const bytes = await this.storage.read(meta.storageKey);
    const src = await PDFDocument.load(bytes);
    const pageCount = src.getPageCount();
    const buffers: { filename: string; buffer: Buffer }[] = [];
    let part = 0;
    for (const range of ranges) {
      const start = range.start - 1;
      const end = range.end - 1;
      if (start < 0 || end >= pageCount || start > end) {
        throw new AppError(`Invalid range ${range.start}-${range.end} for ${pageCount} pages`, 400);
      }
      const newDoc = await PDFDocument.create();
      const indices = [];
      for (let i = start; i <= end; i++) indices.push(i);
      const copied = await newDoc.copyPages(src, indices);
      copied.forEach((p) => newDoc.addPage(p));
      const out = await newDoc.save();
      part += 1;
      buffers.push({
        filename: `${baseName}-part-${part}.pdf`,
        buffer: Buffer.from(out),
      });
    }
    return buffers;
  }
}
