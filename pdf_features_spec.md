# PDF Tool Suite - Developer Functional Specification

## Purpose

This document explains what each feature does from a product/developer
perspective so a developer can build the functionality.

------------------------------------------------------------------------

# Compress

## Compress PDF

**Purpose:** Reduce PDF file size.

**Flow:** 1. User uploads PDF. 2. System reads PDF content. 3.
Compression level selected (Low/Medium/High). 4. Images are compressed.
5. Embedded fonts/resources optimized. 6. Metadata cleaned if required.
7. New PDF generated. 8. User downloads compressed PDF.

------------------------------------------------------------------------

# Convert

## PDF Converter

**Purpose:** Central module that converts PDF into multiple formats.

**Flow:** 1. User uploads PDF. 2. User selects target format. 3. System
parses content. 4. Convert while preserving: - Text - Images - Tables -
Layout 5. Return converted file.

------------------------------------------------------------------------

# AI PDF

## AI PDF Assistant

**Purpose:** AI chatbot for PDF content interaction.

**Flow:** 1. Upload PDF. 2. Extract text. 3. Create embeddings/vector
storage. 4. User asks question. 5. AI retrieves relevant content. 6.
Generate answer.

------------------------------------------------------------------------

## Chat with PDF

**Purpose:** Conversation interface with uploaded PDF.

**Flow:** 1. Upload PDF. 2. Extract content. 3. User asks questions. 4.
System retrieves matching sections. 5. AI responds.

------------------------------------------------------------------------

## AI PDF Summarizer

**Purpose:** Create summary of PDF.

**Flow:** 1. Upload PDF. 2. Extract text. 3. Analyze content. 4.
Generate: - Short summary - Detailed summary - Bullet points

------------------------------------------------------------------------

## Translate PDF

**Purpose:** Translate PDF into another language.

**Flow:** 1. Upload PDF. 2. Extract text. 3. Select target language. 4.
Translate text. 5. Preserve layout. 6. Generate translated PDF.

------------------------------------------------------------------------

## AI Question Generator

**Purpose:** Generate questions from PDF content.

**Flow:** 1. Upload PDF. 2. Extract text. 3. AI identifies key topics.
4. Generate: - MCQ - Short questions - Interview questions

------------------------------------------------------------------------

# Organize

## Merge PDF

**Purpose:** Combine multiple PDFs into one.

**Flow:** 1. Upload multiple PDFs. 2. Arrange order. 3. Merge pages. 4.
Generate single PDF.

------------------------------------------------------------------------

## Split PDF

**Purpose:** Divide PDF into multiple files.

**Flow:** 1. Upload PDF. 2. Select page range. 3. Generate separate
files.

------------------------------------------------------------------------

## Rotate PDF

**Purpose:** Rotate pages.

**Flow:** 1. Upload PDF. 2. Select pages. 3. Rotate: - 90° - 180° - 270°
4. Save new PDF.

------------------------------------------------------------------------

## Delete PDF Pages

**Purpose:** Remove pages.

**Flow:** 1. Upload PDF. 2. Select pages. 3. Remove selected pages. 4.
Save PDF.

------------------------------------------------------------------------

## Extract PDF Pages

**Purpose:** Export selected pages.

**Flow:** 1. Upload PDF. 2. Select pages. 3. Create new PDF with
selected pages.

------------------------------------------------------------------------

## Organize PDF

**Purpose:** Reorder pages.

**Flow:** 1. Upload PDF. 2. Drag and drop pages. 3. Save updated PDF.

------------------------------------------------------------------------

# View & Edit

## Edit PDF

**Purpose:** Modify PDF content.

Features: - Edit text - Add images - Add shapes - Add signatures

------------------------------------------------------------------------

## PDF Annotator

**Purpose:** Add notes and markups.

Features: - Highlight - Underline - Draw - Sticky notes

------------------------------------------------------------------------

## PDF Reader

**Purpose:** View PDF.

Features: - Zoom - Search - Scroll - Page navigation

------------------------------------------------------------------------

## Number Pages

**Purpose:** Add page numbers.

Flow: 1. Upload PDF. 2. Choose style and position. 3. Apply numbering.

------------------------------------------------------------------------

## Crop PDF

**Purpose:** Remove unwanted page area.

Flow: 1. Select crop area. 2. Apply. 3. Save.

------------------------------------------------------------------------

## Redact PDF

**Purpose:** Permanently hide sensitive information.

Flow: 1. Select content. 2. Remove permanently. 3. Save PDF.

------------------------------------------------------------------------

## Watermark PDF

**Purpose:** Add watermark.

Options: - Text - Image - Transparency - Position

------------------------------------------------------------------------

## PDF Form Filler

**Purpose:** Fill form fields.

Features: - Text input - Checkbox - Signature

------------------------------------------------------------------------

## Share PDF

**Purpose:** Share PDF through link.

Flow: 1. Upload PDF. 2. Generate share link. 3. Set permissions.

------------------------------------------------------------------------

# Convert From PDF

## PDF to Word

Convert PDF → DOCX

## PDF to Excel

Convert PDF → XLSX

## PDF to PPT

Convert PDF → PPTX

## PDF to JPG

Convert PDF pages → Images

------------------------------------------------------------------------

# Convert To PDF

## Word to PDF

DOCX → PDF

## Excel to PDF

XLSX → PDF

## PPT to PDF

PPTX → PDF

## JPG to PDF

Images → PDF

## PDF OCR

Extract text from scanned PDF.

Flow: 1. Upload image/PDF. 2. OCR scans text. 3. Generate searchable
PDF.

------------------------------------------------------------------------

## HTML to PDF

Convert webpage/HTML into PDF.

------------------------------------------------------------------------

## TXT to PDF

Convert text file into PDF.

------------------------------------------------------------------------

## RTF to PDF

Convert Rich Text file into PDF.

------------------------------------------------------------------------

## ODT to PDF

Convert Open Document file into PDF.

------------------------------------------------------------------------

# Sign

## Sign PDF

Purpose: User signs PDF digitally.

Flow: 1. Upload PDF. 2. Draw/upload signature. 3. Place signature. 4.
Save.

------------------------------------------------------------------------

## Request Signatures

Purpose: Send document for external signature.

Flow: 1. Upload PDF. 2. Add recipient emails. 3. Add signature fields.
4. Send requests. 5. Track status.

------------------------------------------------------------------------

# More

## Unlock PDF

Remove password restriction.

------------------------------------------------------------------------

## Protect PDF

Add password protection.

------------------------------------------------------------------------

## Flatten PDF

Convert editable elements into static content.

Use case: Prevent editing of forms and annotations.

------------------------------------------------------------------------

# Scan

## PDF Scanner

Purpose: Create PDF using camera or scanner.

Flow: 1. Capture image. 2. Auto detect edges. 3. Enhance image. 4.
Generate PDF.

------------------------------------------------------------------------

---

# Appendix — Chrome extension implementation map (`extension/`) — v0.4

All tools are **reachable** from `dashboard.html`. Logic lives in `tool-app.mjs`; PDF.js in `lib/pdfjs.mjs`. This build has **no cloud AI/OCR** — all features are local.

**Honest limits:** No browser extension matches Acrobat + cloud converters on every fidelity dimension. Layout-heavy Word/Excel round-trips use **text/table exports** or **Print → PDF** flows. **Protect PDF** (standard encryption) is **not** implemented client-side. **Share link** does not upload to a host (use share sheet or your own cloud). **Redact** draws black boxes; legal redaction often needs server rasterization.

| Area | Implementation |
|------|----------------|
| Compress | Low/Med = rebuild + object streams (keeps text). High = JPEG page pass (smaller, raster). |
| Merge / split (per-page or ranges) / rotate (all or per-page) / delete / extract | pdf-lib |
| Organize | Comma order **or** `organize.html` drag thumbnails |
| Edit PDF | Image overlay with coordinates |
| Annotator | Raster page + ink layer merged back |
| Reader | `viewer.html` + search on extracted text |
| Number / crop / watermark | Positions, opacity, optional image watermark |
| Redact | User-entered rectangles |
| Forms | JSON field map + flatten when possible |
| Share | Web Share API or clipboard note |
| PDF → Word / Excel / PPT | Text extraction → docx / xlsx / pptxgen (lossy) |
| PDF → JPG | pdf.js render |
| Word → PDF | mammoth → HTML tab → user Print to PDF |
| Excel → PDF | SheetJS → HTML table tab → Print |
| PPT → PDF | Zip text extract → text PDF |
| JPG → PDF | pdf-lib embed JPEG/PNG/WebP |
| HTML / TXT / RTF / ODT → PDF | HTML print flow; txt/rtf/odt → pdf-lib text PDF |
| Sign | Canvas → PNG embedded |
| Request signatures | `mailto:` template |
| Unlock | Password load + save try |
| Protect | Not implemented (see note in tool) |
| Flatten | Form flatten + save |
| Scanner | Photos → PDF |

**Legend:** Typical conversions and PDF tools run **entirely on-device** in the browser.
