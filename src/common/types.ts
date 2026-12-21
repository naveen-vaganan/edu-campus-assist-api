export type Language = 'EN' | 'TA';

export const DOC_TYPES = ['regulation', 'syllabus', 'circular', 'fee', 'timetable', 'faq', 'other'] as const;
export type DocType = (typeof DOC_TYPES)[number];

export interface ChatFilters {
  language?: Language;
  programme?: string;
  regulationYear?: string;
  docType?: string;
}

/** A stored chunk in the `chunked_docs` collection. */
export interface ChunkDocument {
  doc_id: string;
  title: string;
  doc_type: string;
  programme: string;
  regulation_year: string;
  language: string;
  section: string;
  page: number;
  chunk_index: number;
  text: string;
  embedding: number[];
  is_active: boolean;
  created_at: Date;
  deactivated_at?: Date;
  superseded_by?: string;
}

export interface Citation {
  docId: string;
  title: string;
  section: string;
  page: number;
  score: number;
}

export type ChatRole = 'user' | 'assistant';

export interface ChatTurn {
  role: ChatRole;
  content: string;
  citations?: Citation[];
  fallback?: boolean;
  timestamp: Date;
}

export interface ChatMemoryDocument {
  session_id: string;
  turns: ChatTurn[];
  updated_at: Date;
}
