import {pageKey, parseAnchor, type PageComment} from './anchor.ts';

export type NoteSearchIndex = ReadonlyMap<string, readonly string[]>;
export function searchTerms(query: string): string[] {
  return normalize(query).split(/\s+/u).filter(Boolean);
}
function normalize(value: string): string {
  return value.normalize('NFKC').toLowerCase();
}
/** Rebuild only when loaded notes change, never for each keystroke. */
export function indexNotes(records: readonly PageComment[]): NoteSearchIndex {
  return new Map(records.map(record => {
    const page = pageKey(record.url), quote = parseAnchor(record.url);
    let decodedPage = page;
    try { decodedPage = decodeURIComponent(page); } catch { /* Keep URLs with malformed percent escapes searchable. */ }
    // Text Fragment context is positioning metadata, not part of the selected quote.
    const fields = [record.comment, quote.start, quote.end ?? '', page, decodedPage].map(normalize);
    return [record.url, fields];
  }));
}
export function searchNotes(records: PageComment[], index: NoteSearchIndex, terms: readonly string[]): PageComment[] {
  if (!terms.length) return records;
  return records.filter(record => {
    const fields = index.get(record.url) ?? [];
    return terms.every(term => fields.some(field => field.includes(term)));
  });
}
