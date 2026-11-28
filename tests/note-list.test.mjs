import assert from 'node:assert/strict';
import {test} from 'node:test';
import {filterNotes} from '../extension/comments/list.ts';
const records=['https://example.test/a?q=1#route:~:text=one','https://example.test/a?q=2#route:~:text=two','https://sub.example.test/a#:~:text=three','http://example.test:8080/b#:~:text=four'].map(url=>({url,comment:'Note',updatedAt:'2026-11-28T00:00:00Z'}));
test('Page filtering retains query and route while ignoring the text directive',()=>{
  assert.deepEqual(filterNotes(records,'page','https://example.test/a?q=1#route'),[records[0]]);
  assert.deepEqual(filterNotes(records,'page','https://example.test/a?q=1#route:~:text=other'),[records[0]]);
  assert.deepEqual(filterNotes(records,'page','https://example.test/a?q=1'),[]);
});
test('Unsupported active pages never broaden the page scope; All includes every note',()=>{
  for(const url of ['', 'chrome://settings/', 'https://user:secret@example.test/']) assert.deepEqual(filterNotes(records,'page',url),[]);
  assert.deepEqual(filterNotes(records,'all',''),records);
});
