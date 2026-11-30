import assert from 'node:assert/strict';
import {test} from 'node:test';
import {filterNotes} from '../extension/comments/list.ts';
const records = [
  'https://example.test/a?q=1#route:~:text=one',
  'https://example.test/a?q=1#/other:~:text=two',
  'https://example.test/a?q=1#:~:text=three',
  'https://example.test/a?q=2#route:~:text=four',
  'https://sub.example.test/a?q=1#:~:text=five',
  'http://example.test:8080/b#:~:text=six'
].map(url => ({url, comment:'Note', updatedAt:'2026-11-28T00:00:00Z'}));
test('Page filtering groups all fragments and keeps the query and origin', () => {
  for (const hash of ['', '#', '#route', '#/other', '#:~:text=one', '#new:~:text=two']) {
    assert.deepEqual(filterNotes(records,'page','https://example.test/a?q=1'+hash),records.slice(0,3));
  }
  assert.deepEqual(filterNotes(records,'page','https://example.test/a?q=2'),[records[3]]);
  assert.deepEqual(filterNotes(records,'page','https://example.test/a'),[]);
});
test('Unsupported active pages never broaden the page scope; All includes every note',()=>{
  for(const url of ['', 'chrome://settings/', 'https://user:secret@example.test/']) assert.deepEqual(filterNotes(records,'page',url),[]);
  assert.deepEqual(filterNotes(records,'all',''),records);
});
