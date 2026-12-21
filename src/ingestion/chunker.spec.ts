import { readFileSync } from 'fs';
import { join } from 'path';
import { chunkDocument } from './chunker';
import { cleanText, isHeading, removeRepeatedLines } from './text-cleaner';

const sample = (name: string) => readFileSync(join(__dirname, '..', '..', 'sample-docs', name), 'utf8');

describe('cleanText', () => {
  it('normalises line endings, control characters and repeated whitespace', () => {
    const dirty = 'Rule\r\n  2.1   Attendance\u0000  is   75%\t\trequired.\n\n\n\nNext\u00A0para';
    expect(cleanText(dirty)).toBe('Rule\n2.1 Attendance is 75% required.\n\nNext para');
  });

  it('keeps Tamil characters intact', () => {
    expect(cleanText('வருகைப்   பதிவு  75%')).toBe('வருகைப் பதிவு 75%');
  });
});

describe('isHeading', () => {
  it.each(['## 2. Attendance Requirements', '2.1 Attendance', 'R7. Attendance Requirements', 'ATTENDANCE REQUIREMENTS', 'கேள்வி 3: கட்டணம்?', '# Title'])(
    'detects heading: %s',
    (line) => expect(isHeading(line)).toBe(true),
  );

  it.each([
    'A student must earn a minimum of 75% attendance in each course to be eligible.',
    'Payments made after 30 November 2026 will attract a late fee of Rs. 1,000.',
    '',
  ])('does not treat body text as heading: %s', (line) => expect(isHeading(line)).toBe(false));
});

describe('removeRepeatedLines', () => {
  it('drops running headers/footers and page numbers across pages', () => {
    const pages = [1, 2, 3, 4].map((n) => ({
      page: n,
      text: 'Al-Ameen Engineering College\nContent of page ' + n + ' about attendance.\nPage ' + n + ' of 4',
    }));
    const out = removeRepeatedLines(pages);
    for (const p of out) {
      expect(p.text).not.toContain('Al-Ameen Engineering College');
      expect(p.text).not.toMatch(/Page \d of 4/);
      expect(p.text).toContain('attendance');
    }
  });
});

describe('chunkDocument', () => {
  it('returns no chunks for empty input', async () => {
    expect(await chunkDocument([])).toEqual([]);
  });

  it('keeps a short document as a single chunk with its heading and page', async () => {
    const chunks = await chunkDocument([{ page: 3, text: '## Library\nThe library is open from 8:30 AM.' }]);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toMatchObject({ section: 'Library', page: 3, chunkIndex: 0 });
  });

  it('splits long text into chunks near the target size with overlap and sequential indexes', async () => {
    const sentence = 'Students must submit the assignment before the deadline announced by the faculty. ';
    const text = '## Assignments\n' + sentence.repeat(120); // ~10k chars
    const chunks = await chunkDocument([{ page: 1, text }], { chunkSize: 2000, chunkOverlap: 300 });
    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks) {
      expect(c.text.length).toBeLessThanOrEqual(2000);
      expect(c.section).toBe('Assignments');
    }
    expect(chunks.map((c) => c.chunkIndex)).toEqual(chunks.map((_, i) => i));
    // Overlap: the end of one chunk reappears at the start of the next.
    const tail = chunks[0].text.slice(-60);
    expect(chunks[1].text.includes(tail.slice(0, 30))).toBe(true);
  });

  it('assigns section headings and page numbers from the source pages', async () => {
    const filler = (label: string) => (label + ' ').repeat(150);
    const pages = [
      { page: 1, text: '## 1. General\n' + filler('general rules apply to all students.') },
      { page: 2, text: '## 2. Attendance Requirements\n' + filler('attendance of 75 percent is required.') },
      { page: 3, text: '## 3. Assessment Pattern\n' + filler('internal assessment carries forty marks.') },
    ];
    const chunks = await chunkDocument(pages, { chunkSize: 2000, chunkOverlap: 300 });
    const sections = new Set(chunks.map((c) => c.section));
    expect(sections).toEqual(new Set(['1. General', '2. Attendance Requirements', '3. Assessment Pattern']));
    const attendance = chunks.filter((c) => c.section === '2. Attendance Requirements');
    expect(attendance.every((c) => c.page === 2)).toBe(true);
    expect(chunks.find((c) => c.section === '3. Assessment Pattern')?.page).toBe(3);
  });

  it('chunks the English sample regulation into sensible sections', async () => {
    const text = cleanText(sample('r2023-attendance-assessment-regulations-en.md'));
    const chunks = await chunkDocument([{ page: 1, text }]);
    expect(chunks.length).toBeGreaterThanOrEqual(1);
    expect(chunks.some((c) => c.text.includes('75%'))).toBe(true);
    expect(chunks.every((c) => c.text.length <= 2000)).toBe(true);
  });

  it('chunks the Tamil FAQ and preserves Tamil text', async () => {
    const text = cleanText(sample('student-helpdesk-faq-ta.txt'));
    const chunks = await chunkDocument([{ page: 1, text }]);
    expect(chunks.length).toBeGreaterThanOrEqual(1);
    expect(chunks.map((c) => c.text).join('\n')).toContain('நூலக');
  });

  it('rejects overlap >= chunk size', async () => {
    await expect(chunkDocument([{ page: 1, text: 'x' }], { chunkSize: 100, chunkOverlap: 100 })).rejects.toThrow();
  });
});
