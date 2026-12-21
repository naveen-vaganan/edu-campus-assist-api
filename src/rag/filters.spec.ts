import { buildMetadataFilter } from './filters';

describe('buildMetadataFilter', () => {
  it('always restricts to active chunks', () => {
    expect(buildMetadataFilter()).toEqual({ is_active: true });
    expect(buildMetadataFilter({})).toEqual({ is_active: true });
  });

  it('adds the language filter as-is (uppercased)', () => {
    expect(buildMetadataFilter({ language: 'ta' as 'TA' })).toEqual({
      $and: [{ is_active: true }, { language: 'TA' }],
    });
  });

  it('lets programme/regulation "ALL" documents through specific filters', () => {
    expect(buildMetadataFilter({ programme: 'BE-CSE', regulationYear: 'r2023' })).toEqual({
      $and: [
        { is_active: true },
        { programme: { $in: ['BE-CSE', 'ALL'] } },
        { regulation_year: { $in: ['R2023', 'ALL'] } },
      ],
    });
  });

  it('ignores programme/regulation filters set to ALL and empty strings', () => {
    expect(buildMetadataFilter({ programme: 'ALL', regulationYear: ' ', docType: '' })).toEqual({ is_active: true });
  });

  it('combines every user filter with is_active', () => {
    expect(
      buildMetadataFilter({ language: 'EN', programme: 'UG', regulationYear: 'R2023', docType: 'Fee' }),
    ).toEqual({
      $and: [
        { is_active: true },
        { language: 'EN' },
        { programme: { $in: ['UG', 'ALL'] } },
        { regulation_year: { $in: ['R2023', 'ALL'] } },
        { doc_type: 'fee' },
      ],
    });
  });
});
