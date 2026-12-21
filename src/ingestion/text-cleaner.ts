export interface PageText {
  page: number;
  text: string;
}

/**
 * Normalises extracted text: line endings, control characters, non-breaking spaces,
 * repeated spaces/tabs and excessive blank lines. Keeps paragraph breaks (\n\n).
 */
export function cleanText(input: string): string {
  return input
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/\f/g, '\n\n')
    // control chars except tab and newline
    .replace(/[\u0000-\u0008\u000B\u000E-\u001F\u007F-\u009F]/g, '')
    // zero-width characters and BOM
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const PAGE_NUMBER_LINE = /^(?:page\s*)?\d+(?:\s*(?:of|\/)\s*\d+)?$|^-\s*\d+\s*-$/i;

/**
 * Removes lines that repeat on most pages (running headers/footers) and bare page-number lines.
 * Only applied when the document has at least 3 pages.
 */
export function removeRepeatedLines(pages: PageText[]): PageText[] {
  const cleaned = pages.map((p) => ({ page: p.page, text: cleanText(p.text) }));
  if (cleaned.length >= 3) {
    const counts = new Map<string, number>();
    for (const p of cleaned) {
      const lines = p.text.split('\n').filter(Boolean);
      const edges = new Set([...lines.slice(0, 2), ...lines.slice(-2)]);
      for (const line of edges) counts.set(line, (counts.get(line) ?? 0) + 1);
    }
    const threshold = Math.ceil(cleaned.length * 0.6);
    const repeated = new Set(
      [...counts.entries()].filter(([line, n]) => n >= threshold && line.length <= 120).map(([line]) => line),
    );
    for (const p of cleaned) {
      p.text = p.text
        .split('\n')
        .filter((line) => !repeated.has(line))
        .join('\n');
    }
  }
  for (const p of cleaned) {
    p.text = p.text
      .split('\n')
      .filter((line) => !PAGE_NUMBER_LINE.test(line.trim()))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  return cleaned;
}

const MARKDOWN_HEADING = /^#{1,6}\s+(.+?)\s*#*$/;
const NUMBERED_HEADING = /^(?:\d+(?:\.\d+)*)[.)]?\s+\S.{0,90}$/;
// "R7. Attendance Requirements", "Section 3: Assessment". Regulation labels like "R2023 | Language: ..." are excluded.
const CLAUSE_HEADING = /^(?:R\s?\d{1,2}(?:\.\d+)*|(?:REG|Regulation|Clause|Section|Chapter|Unit|Annexure|Part|Module)\s*[-.:]?\s*\d+[A-Za-z]?(?:\.\d+)*)[.):]?\s+\S.{0,80}$/i;
const KEYWORD_HEADING = /^(?:Q\d*[.):]|FAQ|Question|கேள்வி)\s*\S?.{0,110}$/i;

/** Heuristic: is this line a section heading (English or Tamil)? */
export function isHeading(line: string): boolean {
  const l = line.trim();
  if (!l || l.length > 120) return false;
  if (MARKDOWN_HEADING.test(l)) return true;
  if (CLAUSE_HEADING.test(l)) return true;
  if (KEYWORD_HEADING.test(l)) return true;
  if (NUMBERED_HEADING.test(l) && l.length <= 70 && !/[.;,:]$/.test(l) && l.split(' ').length <= 10) return true;
  // Short ALL-CAPS line (Latin only) such as "ATTENDANCE REQUIREMENTS"
  if (/^[A-Z][A-Z0-9 &/(),.'\-:]+$/.test(l) && l.length >= 4 && l.split(' ').length <= 12) return true;
  // Short line ending with a colon, e.g. "Eligibility:" or "தகுதி:"
  if (/[:：]$/.test(l) && l.length <= 60 && l.split(' ').length <= 8) return true;
  return false;
}

export function headingText(line: string): string {
  const l = line.trim();
  const m = MARKDOWN_HEADING.exec(l);
  return (m ? m[1] : l).trim();
}
