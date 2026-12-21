import { trimTurns } from './chat-memory.service';

describe('trimTurns', () => {
  it('keeps only the last N messages', () => {
    expect(trimTurns([1, 2, 3, 4, 5, 6, 7, 8], 6)).toEqual([3, 4, 5, 6, 7, 8]);
  });
  it('returns all messages when under the limit', () => {
    expect(trimTurns([1, 2], 6)).toEqual([1, 2]);
  });
});
