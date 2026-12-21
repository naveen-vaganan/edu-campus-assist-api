import { BadRequestException, Logger } from '@nestjs/common';
import { execFile } from 'child_process';
import { mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import * as mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';
import { PageText, cleanText, removeRepeatedLines } from './text-cleaner';

export type SupportedFormat = 'pdf' | 'docx' | 'text';

export interface ParsedDocument {
  format: SupportedFormat;
  pages: PageText[];
  parser?: 'poppler' | 'pdf-parse' | 'mammoth' | 'text';
}

const logger = new Logger('DocumentParser');

export function detectFormat(filename: string, mimetype?: string): SupportedFormat {
  const ext = (filename.split('.').pop() ?? '').toLowerCase();
  if (ext === 'pdf' || mimetype === 'application/pdf') return 'pdf';
  if (
    ext === 'docx' ||
    mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx';
  }
  if (['txt', 'md', 'markdown'].includes(ext) || (mimetype ?? '').startsWith('text/')) return 'text';
  throw new BadRequestException(`Unsupported file type "${ext || mimetype}". Upload PDF, DOCX, TXT or MD.`);
}

/**
 * Poppler's `pdftotext` handles complex scripts such as Tamil correctly (pdf.js, used by
 * pdf-parse, can emit stray control characters inside Tamil ligatures). Pages are separated
 * by form-feed characters. Returns null when poppler is not installed.
 */
async function parsePdfWithPoppler(buffer: Buffer): Promise<PageText[] | null> {
  const dir = await mkdtemp(join(tmpdir(), 'campus-assist-pdf-'));
  const input = join(dir, 'input.pdf');
  const output = join(dir, 'output.txt');
  try {
    await writeFile(input, buffer);
    await new Promise<void>((resolve, reject) => {
      execFile('pdftotext', ['-enc', 'UTF-8', input, output], { timeout: 60_000 }, (err) =>
        err ? reject(err) : resolve(),
      );
    });
    const text = await readFile(output, 'utf8');
    const pages = text.split('\f');
    if (pages.length && pages[pages.length - 1].trim() === '') pages.pop();
    return pages.map((t, i) => ({ page: i + 1, text: t }));
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      logger.warn('pdftotext (poppler-utils) not found; falling back to pdf-parse.');
      return null;
    }
    throw err;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function parsePdfWithPdfParse(buffer: Buffer): Promise<PageText[]> {
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const result = await parser.getText();
    return result.pages.map((p) => ({ page: p.num, text: p.text ?? '' }));
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}

/** DOCX has no fixed pages; we split on explicit page breaks when Word stored them. */
async function parseDocx(buffer: Buffer): Promise<PageText[]> {
  const { value } = await mammoth.extractRawText({ buffer });
  return value.split('\f').map((text, i) => ({ page: i + 1, text }));
}

function parsePlainText(buffer: Buffer): PageText[] {
  return buffer
    .toString('utf8')
    .split('\f')
    .map((t, i) => ({ page: i + 1, text: t }));
}

export async function parseDocument(buffer: Buffer, filename: string, mimetype?: string): Promise<ParsedDocument> {
  const format = detectFormat(filename, mimetype);
  let pages: PageText[];
  let parser: ParsedDocument['parser'];
  try {
    if (format === 'pdf') {
      const poppler = await parsePdfWithPoppler(buffer);
      if (poppler) {
        pages = poppler;
        parser = 'poppler';
      } else {
        pages = await parsePdfWithPdfParse(buffer);
        parser = 'pdf-parse';
      }
    } else if (format === 'docx') {
      pages = await parseDocx(buffer);
      parser = 'mammoth';
    } else {
      pages = parsePlainText(buffer);
      parser = 'text';
    }
  } catch (err) {
    if (err instanceof BadRequestException) throw err;
    throw new BadRequestException(`Could not read ${format.toUpperCase()} file: ${(err as Error).message}`);
  }
  const cleaned = format === 'pdf' ? removeRepeatedLines(pages) : pages.map((p) => ({ page: p.page, text: cleanText(p.text) }));
  const nonEmpty = cleaned.filter((p) => p.text.length > 0);
  if (!nonEmpty.length) {
    throw new BadRequestException(
      'No extractable text found. Scanned/image-only documents need OCR before upload (OCR is out of scope for v1).',
    );
  }
  return { format, pages: nonEmpty, parser };
}
