import { ChatFilters } from '../common/types';

export type VectorFilter = Record<string, unknown>;

/**
 * Builds the Atlas Vector Search pre-filter.
 * Always restricts to is_active: true, then adds any user-selected filters.
 * Documents tagged programme/regulation_year "ALL" (e.g. college-wide circulars and FAQs)
 * stay visible when a student filters by a specific programme or regulation.
 */
export function buildMetadataFilter(filters?: ChatFilters): VectorFilter {
  const clauses: VectorFilter[] = [{ is_active: true }];

  const language = filters?.language?.trim().toUpperCase();
  if (language) clauses.push({ language });

  const programme = filters?.programme?.trim();
  if (programme && programme.toUpperCase() !== 'ALL') {
    clauses.push({ programme: { $in: [programme, 'ALL'] } });
  }

  const regulationYear = filters?.regulationYear?.trim().toUpperCase();
  if (regulationYear && regulationYear !== 'ALL') {
    clauses.push({ regulation_year: { $in: [regulationYear, 'ALL'] } });
  }

  const docType = filters?.docType?.trim().toLowerCase();
  if (docType && docType !== 'all') clauses.push({ doc_type: docType });

  return clauses.length === 1 ? clauses[0] : { $and: clauses };
}
