import { noteListPageKey, type PageComment } from './anchor.ts';
import type { CommentStorageState } from './bookmark-store';
export type NoteScope = 'all' | 'page';
export type NoteData = {records: PageComment[]; legacyRecords: PageComment[]; storage: CommentStorageState};
export function filterNotes(records: PageComment[], scope: NoteScope, currentUrl: string): PageComment[] {
  if (scope === 'all') return records;
  try {
    const page = noteListPageKey(currentUrl);
    return records.filter(record => noteListPageKey(record.url) === page);
  } catch { return []; }
}
