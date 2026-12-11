import crypto from 'node:crypto';
import path from 'node:path';
import mammoth from 'mammoth';
import type { DocumentProcessingStatus } from '../../shared/types';

export interface ProcessedDocument {
  sanitizedFilename: string;
  extension: string;
  mimeType: string;
  byteSize: number;
  fileHash: string;
  textHash: string;
  pageCount: number;
  rawText: string;
  processingStatus: DocumentProcessingStatus;
  processingNotes: string | null;
  chunks: ExtractedChunk[];
}

export interface ExtractedChunk {
  chunkIndex: number;
  pageNumber: number;
  sectionTitle: string;
  content: string;
  startOffset: number;
  endOffset: number;
  tokenEstimate: number;
}

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.docx', '.txt', '.md']);
const MAX_FILE_BYTES = 15 * 1024 * 1024; // 15 MB

export function sanitizeFilename(filename: string): string {
  const base = path.basename(filename || 'document.txt');
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  return cleaned.length > 0 ? cleaned.slice(0, 120) : 'document.txt';
}

export function validateUploadFile(filename: string, byteSize: number): { ok: true; ext: string; sanitized: string } | { ok: false; error: string } {
  const sanitized = sanitizeFilename(filename);
  const ext = path.extname(sanitized).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      error: `Unsupported file format "${ext || 'unknown'}". Supported formats: PDF, DOCX, TXT, Markdown (.md).`,
    };
  }
  if (byteSize <= 0) {
    return { ok: false, error: 'Uploaded file is empty.' };
  }
  if (byteSize > MAX_FILE_BYTES) {
    return { ok: false, error: `File exceeds the 15 MB maximum upload limit (${(byteSize / 1024 / 1024).toFixed(1)} MB).` };
  }
  return { ok: true, ext, sanitized };
}

export function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

export function cleanExtractedText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
}

async function extractPdfText(buffer: Buffer): Promise<{ text: string; pageCount: number; ocrRequired: boolean; notes: string | null }> {
  // Dynamically import pdfjs-dist legacy build for Node.js compatibility
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const data = new Uint8Array(buffer);
  const loadingTask = pdfjs.getDocument({ data, useSystemFonts: true, verbosity: 0 });
  const pdfDoc = await loadingTask.promise;
  const pageCount = pdfDoc.numPages || 1;
  const pageTexts: string[] = [];

  for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);
    const textContent = await page.getTextContent();
    const strings = textContent.items
      .map((item) => ('str' in item ? item.str : ''))
      .filter(Boolean);
    const pageBody = strings.join(' ').replace(/\s{2,}/g, ' ').trim();
    pageTexts.push(`[Page ${pageNum}]\n${pageBody}`);
  }

  const combined = cleanExtractedText(pageTexts.join('\n\n'));
  const nonMarkerText = combined.replace(/\[Page \d+\]/g, '').replace(/\s+/g, '');

  if (nonMarkerText.length < Math.max(25, pageCount * 10)) {
    return {
      text: combined,
      pageCount,
      ocrRequired: true,
      notes:
        'Scanned PDF detected: No extractable text layer was found across pages. Built-in OCR is not enabled in this lightweight runtime; configure an external OCR step or upload a text-searchable PDF/Markdown/DOCX file.',
    };
  }

  return {
    text: combined,
    pageCount,
    ocrRequired: false,
    notes: null,
  };
}

export async function processDocumentBuffer(params: {
  filename: string;
  mimeType: string;
  buffer: Buffer;
}): Promise<ProcessedDocument> {
  const validation = validateUploadFile(params.filename, params.buffer.byteLength);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  const { ext, sanitized } = validation;
  const fileHash = sha256Hex(params.buffer);

  // Magic-byte verification for binary document formats
  if (ext === '.pdf') {
    const header = params.buffer.subarray(0, 5).toString('ascii');
    if (!header.startsWith('%PDF')) {
      throw new Error(`File "${sanitized}" does not have a valid PDF signature (%PDF).`);
    }
  } else if (ext === '.docx') {
    if (params.buffer.byteLength < 4 || params.buffer[0] !== 0x50 || params.buffer[1] !== 0x4b) {
      throw new Error(`File "${sanitized}" is not a valid DOCX archive.`);
    }
  }

  let rawText = '';
  let pageCount = 1;
  let processingStatus: DocumentProcessingStatus = 'processed';
  let processingNotes: string | null = null;

  if (ext === '.txt' || ext === '.md') {
    rawText = cleanExtractedText(params.buffer.toString('utf8'));
    pageCount = Math.max(1, Math.ceil(rawText.length / 3000));
  } else if (ext === '.docx') {
    const result = await mammoth.extractRawText({ buffer: params.buffer });
    rawText = cleanExtractedText(result.value || '');
    pageCount = Math.max(1, Math.ceil(rawText.length / 3000));
    if (result.messages.length > 0) {
      processingNotes = result.messages.map((m) => m.message).slice(0, 3).join('; ');
    }
    if (!rawText) {
      processingStatus = 'failed';
      processingNotes = 'DOCX contained no extractable text.';
    }
  } else if (ext === '.pdf') {
    try {
      const pdfRes = await extractPdfText(params.buffer);
      rawText = pdfRes.text;
      pageCount = pdfRes.pageCount;
      if (pdfRes.ocrRequired) {
        processingStatus = 'ocr_required';
        processingNotes = pdfRes.notes;
      }
    } catch (err) {
      processingStatus = 'failed';
      processingNotes = `PDF parsing failed: ${err instanceof Error ? err.message : 'Invalid PDF structure'}`;
      rawText = '';
    }
  }

  const textHash = sha256Hex(rawText.toLowerCase().replace(/\s+/g, ' ').trim());
  const chunks = processingStatus === 'processed' && rawText.length > 0 ? chunkDocumentText(rawText) : [];

  return {
    sanitizedFilename: sanitized,
    extension: ext,
    mimeType: params.mimeType || 'application/octet-stream',
    byteSize: params.buffer.byteLength,
    fileHash,
    textHash,
    pageCount,
    rawText,
    processingStatus,
    processingNotes,
    chunks,
  };
}

export function chunkDocumentText(rawText: string, targetChars = 750, overlapChars = 120): ExtractedChunk[] {
  const cleaned = cleanExtractedText(rawText);
  if (!cleaned) return [];

  const lines = cleaned.split('\n');
  let currentPage = 1;
  let currentSection = 'Overview';

  interface SectionBlock {
    pageNumber: number;
    sectionTitle: string;
    text: string;
    startOffset: number;
  }

  const blocks: SectionBlock[] = [];
  let runningOffset = 0;
  let bufferLines: string[] = [];
  let blockStartOffset = 0;

  const flushBlock = () => {
    const text = bufferLines.join('\n').trim();
    const hasBodyContent = bufferLines.some((l) => l.trim() && !/^#{1,4}\s+/.test(l.trim()));
    if (text.length > 0 && hasBodyContent) {
      blocks.push({
        pageNumber: currentPage,
        sectionTitle: currentSection,
        text,
        startOffset: blockStartOffset,
      });
    }
    bufferLines = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    const pageMatch = /^\[Page\s+(\d+)\]/i.exec(trimmed);
    const mdHeadingMatch = /^#{1,4}\s+(.+)$/.exec(trimmed);
    const numberedHeadingMatch = /^(\d+(?:\.\d+){0,2})\s+([A-Z][A-Za-z0-9\s\-/()]{2,60})$/.exec(trimmed);

    if (pageMatch) {
      flushBlock();
      currentPage = Math.max(1, parseInt(pageMatch[1], 10));
      blockStartOffset = runningOffset + line.length + 1;
    } else if (mdHeadingMatch) {
      flushBlock();
      currentSection = mdHeadingMatch[1].trim().slice(0, 90);
      blockStartOffset = runningOffset;
      bufferLines.push(line);
    } else if (numberedHeadingMatch) {
      flushBlock();
      currentSection = `${numberedHeadingMatch[1]} ${numberedHeadingMatch[2].trim()}`.slice(0, 90);
      blockStartOffset = runningOffset;
      bufferLines.push(line);
    } else {
      if (bufferLines.length === 0) {
        blockStartOffset = runningOffset;
      }
      bufferLines.push(line);
    }

    runningOffset += line.length + 1;
  }
  flushBlock();

  if (blocks.length === 0 && cleaned.length > 0) {
    blocks.push({
      pageNumber: 1,
      sectionTitle: currentSection || 'Overview',
      text: cleaned,
      startOffset: 0,
    });
  }

  const chunks: ExtractedChunk[] = [];
  let chunkIndex = 0;

  for (const block of blocks) {
    if (block.text.length <= targetChars) {
      chunks.push({
        chunkIndex: chunkIndex++,
        pageNumber: block.pageNumber,
        sectionTitle: block.sectionTitle,
        content: block.text,
        startOffset: block.startOffset,
        endOffset: block.startOffset + block.text.length,
        tokenEstimate: Math.max(1, Math.ceil(block.text.length / 4)),
      });
      continue;
    }

    // Split long sections on paragraph/sentence boundaries with overlap
    let cursor = 0;
    while (cursor < block.text.length) {
      let end = Math.min(block.text.length, cursor + targetChars);
      if (end < block.text.length) {
        const lastNewline = block.text.lastIndexOf('\n', end);
        const lastPeriod = block.text.lastIndexOf('. ', end);
        const splitPoint = Math.max(lastNewline, lastPeriod);
        if (splitPoint > cursor + Math.floor(targetChars * 0.45)) {
          end = splitPoint + 1;
        }
      }
      const slice = block.text.slice(cursor, end).trim();
      if (slice.length > 0) {
        chunks.push({
          chunkIndex: chunkIndex++,
          pageNumber: block.pageNumber,
          sectionTitle: block.sectionTitle,
          content: slice,
          startOffset: block.startOffset + cursor,
          endOffset: block.startOffset + end,
          tokenEstimate: Math.max(1, Math.ceil(slice.length / 4)),
        });
      }
      if (end >= block.text.length) break;
      cursor = Math.max(cursor + 1, end - overlapChars);
    }
  }

  return chunks;
}
