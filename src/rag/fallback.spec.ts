import {
  FALLBACK_MESSAGE_EN,
  FALLBACK_MESSAGE_TA,
  containsTamil,
  fallbackMessage,
  isWeakRetrieval,
} from './fallback';
import { OFFICE_NOTE_EN, OFFICE_NOTE_TA, buildRetrievalQuery, ensureOfficeNote, isFeeOrEligibilityQuery } from './prompt';

describe('isWeakRetrieval', () => {
  const threshold = 0.55;

  it('is weak when no chunks are returned', () => {
    expect(isWeakRetrieval([], threshold)).toBe(true);
  });

  it('is weak when the top score is below the threshold', () => {
    expect(isWeakRetrieval([{ score: 0.54 }, { score: 0.3 }], threshold)).toBe(true);
  });

  it('is not weak when the top score equals or exceeds the threshold', () => {
    expect(isWeakRetrieval([{ score: 0.55 }], threshold)).toBe(false);
    expect(isWeakRetrieval([{ score: 0.82 }, { score: 0.4 }], threshold)).toBe(false);
  });

  it('uses the best score even if results are unordered', () => {
    expect(isWeakRetrieval([{ score: 0.2 }, { score: 0.9 }], threshold)).toBe(false);
  });
});

describe('fallbackMessage', () => {
  it('uses the exact English fallback by default', () => {
    expect(fallbackMessage('What is the hostel fee?')).toBe(
      "I couldn't find this in the college documents. Please check with the department or college office.",
    );
    expect(fallbackMessage('anything', 'EN')).toBe(FALLBACK_MESSAGE_EN);
  });

  it('uses the Tamil fallback for Tamil questions or TA filter', () => {
    expect(fallbackMessage('விடுதி கட்டணம் என்ன?')).toBe(FALLBACK_MESSAGE_TA);
    expect(fallbackMessage('hostel fee?', 'TA')).toBe(FALLBACK_MESSAGE_TA);
    expect(containsTamil('வணக்கம்')).toBe(true);
  });
});

describe('office verification note', () => {
  it('detects fee and exam-eligibility questions in EN and TA', () => {
    expect(isFeeOrEligibilityQuery('What is the exam fee?')).toBe(true);
    expect(isFeeOrEligibilityQuery('Am I eligible for the exam with 70% attendance?')).toBe(true);
    expect(isFeeOrEligibilityQuery('தேர்வு கட்டணம் எவ்வளவு?')).toBe(true);
    expect(isFeeOrEligibilityQuery('What are the library timings?')).toBe(false);
  });

  it('appends the note only when missing', () => {
    expect(ensureOfficeNote('The fee is Rs. 300.', 'What is the exam fee?')).toContain(OFFICE_NOTE_EN);
    expect(ensureOfficeNote('கட்டணம் ரூ. 300.', 'தேர்வு கட்டணம் எவ்வளவு?')).toContain(OFFICE_NOTE_TA);
    expect(ensureOfficeNote('Ask the college office.', 'fee?')).toBe('Ask the college office.');
    expect(ensureOfficeNote('Library opens at 8:30.', 'library timings?')).toBe('Library opens at 8:30.');
  });
});

describe('buildRetrievalQuery', () => {
  it('prepends the previous user question for short follow-ups', () => {
    expect(buildRetrievalQuery('and for lateral entry?', ['How is attendance calculated?'])).toBe(
      'How is attendance calculated?\nand for lateral entry?',
    );
  });

  it('keeps long standalone questions unchanged', () => {
    const q = 'What is the minimum attendance required to write the end semester examination?';
    expect(buildRetrievalQuery(q, ['previous'])).toBe(q);
    expect(buildRetrievalQuery('short?', [])).toBe('short?');
  });
});
