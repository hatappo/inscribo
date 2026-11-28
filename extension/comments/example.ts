import {directiveUrl, type PageComment} from './anchor.ts';
export const EXAMPLE_QUOTE = 'Private notes in the margins of the web, saved as ordinary Chrome bookmarks.';
export function exampleNote(homepage: string | undefined, body: string): PageComment | undefined {
  if (!homepage || !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(homepage)) return;
  return {url: directiveUrl(homepage, {start: EXAMPLE_QUOTE}), comment: body, updatedAt: new Date().toISOString()};
}
