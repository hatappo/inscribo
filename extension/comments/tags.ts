import type {PageComment} from './anchor';
export type NoteTag = {key: string; label: string};
export type TagSuggestion = NoteTag & {count: number};
export type NoteTagIndex = ReadonlyMap<string, readonly NoteTag[]>;
export const tagKey = (value: string) => value.normalize('NFKC').toLowerCase();

export type TaggedNote = {body: string; tags: NoteTag[]};
/** Keep raw text intact while separating the final run of hashtag tokens. */
export function splitNoteTags(body: string): TaggedNote {
  const tags: NoteTag[] = [];
  const words = [...body.matchAll(/\S+/gu)];
  let tagStart = body.length;
  for (let i = words.length - 1; i >= 0; i--) {
    const word = words[i]!;
    const match = /^#([\p{L}\p{N}_\p{Extended_Pictographic}\p{Regional_Indicator}][\p{L}\p{M}\p{N}_\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200d-]*)$/u.exec(word[0].normalize('NFKC'));
    if (!match) break;
    tagStart = word.index;
    tags.push({key: tagKey(match[1]!), label: match[1]!});
  }
  const seen = new Set<string>();
  return {
    body: tags.length ? body.slice(0, tagStart).trimEnd() : body,
    tags: tags.reverse().filter(tag => {
      if (seen.has(tag.key)) return false;
      seen.add(tag.key); return true;
    }),
  };
}
export function noteTags(body: string): NoteTag[] { return splitNoteTags(body).tags; }
export function indexTags(records: readonly PageComment[]): NoteTagIndex {
  return new Map(records.map(record => [record.url, noteTags(record.comment)]));
}
export function filterTags(records: PageComment[], index: NoteTagIndex, selected: readonly string[]): PageComment[] {
  if (!selected.length) return records;
  return records.filter(record => selected.every(key => index.get(record.url)?.some(tag => tag.key === key)));
}
export function tagSuggestions(records: readonly PageComment[], index: NoteTagIndex): TagSuggestion[] {
  const tags = new Map<string, TagSuggestion>();
  for (const record of records) for (const tag of index.get(record.url) ?? []) {
    const item = tags.get(tag.key);
    if (item) item.count++; else tags.set(tag.key, {...tag, count: 1});
  }
  return [...tags.values()].sort((a, b) => a.key.localeCompare(b.key));
}
export function tagQuery(query: string, caret: number): {start: number; end: number; term: string} | null {
  const before = query.slice(0, caret);
  const match = /(?:^|\s)([#＃][\p{L}\p{M}\p{N}_\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200d-]*)$/u.exec(before);
  if (!match) return null;
  const start = caret - match[1]!.length;
  const after = /^[\p{L}\p{M}\p{N}_\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200d-]*/u.exec(query.slice(caret))![0];
  return {start, end: caret + after.length, term: tagKey(match[1]!.slice(1))};
}
