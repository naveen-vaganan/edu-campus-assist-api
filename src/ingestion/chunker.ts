import { RecursiveCharacterTextSplitter } from '@langchain/textsplitters';
import { PageText, headingText, isHeading } from './text-cleaner';

export interface ChunkOptions {
  /** Target chunk size in characters (~500 tokens ≈ 2000 chars). */
  chunkSize?: number;
  /** Overlap in characters (~15% ≈ 300 chars). */
  chunkOverlap?: number;
}

export interface DocumentChunk {
  text: string;
  section: string;
  page: number;
  chunkIndex: number;
}

export const DEFAULT_CHUNK_SIZE = 2000;
export const DEFAULT_CHUNK_OVERLAP = 300;

/**
 * Separators ordered from strongest structure to weakest: markdown headings,
 * paragraph breaks, line breaks, sentence ends (Latin ". " and Tamil danda), then words.
 */
export const STRUCTURE_SEPARATORS = [
  '\n# ',
  '\n## ',
  '\n### ',
  '\n#### ',
  '\n\n',
  '\n',
  '. ',
  '? ',
  '! ',
  '। ',
  '; ',
  ' ',
  '',
];

interface Line {
  text: string;
  page: number;
  start: number; // offset in the combined document text
}

interface Section {
  heading: string;
  lines: Line[];
}

function buildLines(pages: PageText[]): { lines: Line[]; fullText: string } {
  const lines: Line[] = [];
  let offset = 0;
  const parts: string[] = [];
  pages.forEach((p, pageIdx) => {
    const pageLines = p.text.split('\n');
    pageLines.forEach((raw, lineIdx) => {
      const isLastOfPage = lineIdx === pageLines.length - 1;
      lines.push({ text: raw, page: p.page, start: offset });
      parts.push(raw);
      // page boundary behaves like a paragraph boundary
      const sep = isLastOfPage && pageIdx < pages.length - 1 ? '\n\n' : isLastOfPage ? '' : '\n';
      parts.push(sep);
      offset += raw.length + sep.length;
    });
  });
  return { lines, fullText: parts.join('') };
}

function groupIntoSections(lines: Line[]): Section[] {
  const sections: Section[] = [];
  let current: Section = { heading: '', lines: [] };
  for (const line of lines) {
    if (isHeading(line.text)) {
      if (current.lines.some((l) => l.text.trim())) sections.push(current);
      current = { heading: headingText(line.text), lines: [line] };
    } else {
      current.lines.push(line);
    }
  }
  if (current.lines.some((l) => l.text.trim())) sections.push(current);
  return sections;
}

/** Merges undersized sections into the following one so chunks stay near the target size. */
function mergeSmallSections(sections: Section[], minSize: number, maxSize: number): Section[] {
  const merged: Section[] = [];
  let pending: Section | null = null;
  const size = (s: Section) => s.lines.reduce((n, l) => n + l.text.length + 1, 0);
  for (const section of sections) {
    if (!pending) {
      pending = { heading: section.heading, lines: [...section.lines] };
      continue;
    }
    if (size(pending) < minSize && size(pending) + size(section) <= maxSize) {
      pending.lines.push(...section.lines);
    } else {
      merged.push(pending);
      pending = { heading: section.heading, lines: [...section.lines] };
    }
  }
  if (pending) {
    // If the tail is tiny, fold it into the previous chunk group.
    if (merged.length && size(pending) < minSize && size(merged[merged.length - 1]) + size(pending) <= maxSize * 1.25) {
      merged[merged.length - 1].lines.push(...pending.lines);
    } else {
      merged.push(pending);
    }
  }
  return merged;
}

function sectionText(section: Section): { text: string; lines: Line[] } {
  // Rebuild text, keeping page boundaries as blank lines.
  let text = '';
  const lines: Line[] = [];
  section.lines.forEach((line, i) => {
    lines.push({ ...line, start: text.length });
    text += line.text;
    if (i < section.lines.length - 1) {
      text += section.lines[i + 1].page !== line.page ? '\n\n' : '\n';
    }
  });
  return { text: text.trim(), lines };
}

/**
 * Post-processes splitter output:
 * 1. Folds tiny fragments (e.g. a lone heading line that the recursive splitter emitted on its own)
 *    into the neighbouring piece.
 * 2. Prepends ~chunkOverlap characters (snapped to a word boundary) from the end of the previous
 *    piece, so consecutive chunks overlap by ~15%.
 * Pieces are produced with chunkSize - chunkOverlap so the final chunk stays within chunkSize.
 */
export function mergeTinyAndOverlap(pieces: string[], chunkSize: number, chunkOverlap: number): string[] {
  const cleaned = pieces.map((p) => p.trim()).filter(Boolean);
  const tinyLimit = Math.max(40, Math.floor(chunkSize * 0.1));
  const merged: string[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    let piece = cleaned[i];
    // Tiny piece followed by more text: attach it to the next piece.
    while (piece.length < tinyLimit && i + 1 < cleaned.length && piece.length + cleaned[i + 1].length + 1 <= chunkSize) {
      piece = piece + '\n' + cleaned[++i];
    }
    // Tiny trailing piece: attach it to the previous piece.
    if (piece.length < tinyLimit && merged.length && merged[merged.length - 1].length + piece.length + 1 <= chunkSize) {
      merged[merged.length - 1] += '\n' + piece;
      continue;
    }
    merged.push(piece);
  }

  if (chunkOverlap <= 0) return merged;
  return merged.map((piece, i) => {
    if (i === 0) return piece;
    const prev = merged[i - 1];
    let tail = prev.slice(Math.max(0, prev.length - chunkOverlap));
    if (prev.length > chunkOverlap) {
      const ws = tail.search(/\s/);
      if (ws >= 0 && ws < tail.length - 1) tail = tail.slice(ws + 1);
    }
    tail = tail.trim();
    return tail ? tail + ' ' + piece : piece;
  });
}

/**
 * Structure-aware recursive chunking:
 * 1. Split the document into sections at detected headings.
 * 2. Merge tiny sections; recursively split large sections on paragraphs -> lines -> sentences.
 * 3. Attach the section heading and starting page to every chunk.
 */
export async function chunkDocument(pages: PageText[], options: ChunkOptions = {}): Promise<DocumentChunk[]> {
  const chunkSize = options.chunkSize ?? DEFAULT_CHUNK_SIZE;
  const chunkOverlap = options.chunkOverlap ?? DEFAULT_CHUNK_OVERLAP;
  if (chunkOverlap >= chunkSize) throw new Error('chunkOverlap must be smaller than chunkSize');

  const { lines } = buildLines(pages);
  const sections = mergeSmallSections(groupIntoSections(lines), Math.floor(chunkSize * 0.3), chunkSize);
  // Reserve room for the overlap that mergeTinyAndOverlap prepends.
  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize: Math.max(200, chunkSize - chunkOverlap),
    chunkOverlap: 0,
    separators: STRUCTURE_SEPARATORS,
    keepSeparator: true,
  });

  const chunks: DocumentChunk[] = [];
  for (const section of sections) {
    const { text, lines: secLines } = sectionText(section);
    if (!text) continue;
    const rawPieces = text.length <= chunkSize ? [text] : await splitter.splitText(text);
    const pieces = rawPieces.length > 1 ? mergeTinyAndOverlap(rawPieces, chunkSize, chunkOverlap) : rawPieces;
    let searchFrom = 0;
    for (const piece of pieces) {
      const trimmed = piece.trim();
      if (!trimmed) continue;
      let idx = text.indexOf(trimmed, searchFrom);
      if (idx === -1) idx = text.indexOf(trimmed);
      if (idx === -1) idx = searchFrom;
      searchFrom = idx + 1;
      // Page of the line containing the chunk start.
      let page = secLines[0]?.page ?? 1;
      for (const l of secLines) {
        if (l.start <= idx) page = l.page;
        else break;
      }
      const firstHeadingInside = trimmed.split('\n').find((l) => isHeading(l));
      const sectionName = section.heading || (firstHeadingInside ? headingText(firstHeadingInside) : '');
      chunks.push({ text: trimmed, section: sectionName, page, chunkIndex: chunks.length });
    }
  }
  return chunks;
}
