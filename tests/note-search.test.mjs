import assert from 'node:assert/strict';
import {test} from 'node:test';
import {directiveUrl} from '../extension/comments/anchor.ts';
import {filterNotes} from '../extension/comments/list.ts';
import {indexNotes, searchNotes, searchTerms} from '../extension/comments/search.ts';
const note=(page,comment,quote)=>({url:directiveUrl(page,quote),comment,updatedAt:'2026-11-28T00:00:00Z'});
const records=[
 note('https://example.test/資料?q=one#route','ＡＢＣ 設計 ｶﾀｶﾅ CAFÉ',{start:'Selected passage',end:'最後の文章',prefix:'unselected-context'}),
 note('https://example.test/other','abc second',{start:'other quote'}),
 note('https://elsewhere.test/','third',{start:'third passage'}),
];
const index=indexNotes(records);
const search=(query,items=records)=>searchNotes(items,index,searchTerms(query));
test('Search combines partial terms across body, stored quote and raw or decoded page URL',()=>{
 assert.deepEqual(search('abc passage 資料 最後'),[records[0]]);
 assert.deepEqual(search('ABC\nsecond'),[records[1]]);
 assert.deepEqual(search('%E8%B3%87%E6%96%99'),[records[0]]);
 assert.deepEqual(search('q=one #route'),[records[0]]);
 assert.deepEqual(search('unselected-context'),[]);
 assert.deepEqual(search('pass'),[records[0],records[2]]);
});
test('Normalization treats case and width alike, retains accents and treats punctuation literally',()=>{
 assert.deepEqual(search('ａｂｃ　カタカナ cafe\u0301'),[records[0]]);
 assert.deepEqual(search('CAFÉ'),[records[0]]);
 assert.deepEqual(search('cafe'),[]);
 assert.deepEqual(search('.*'),[]);
 assert.deepEqual(search('[['),[]);
 assert.equal(search(' \t\n　 '),records);
});
test('Scopes compose with search without mutations, and replacing the index reflects edits',()=>{
 const snapshot=JSON.stringify(records);
 assert.deepEqual(search('passage',filterNotes(records,'page',records[0].url)),[records[0]]);
 assert.deepEqual(search('abc',filterNotes(records,'page','https://example.test/other')),[records[1]]);
 const edited=records.map(record=>({...record,comment:'updated'}));
 assert.deepEqual(searchNotes(edited,indexNotes(edited),searchTerms('abc')),[]);
 assert.equal(JSON.stringify(records),snapshot);
 const malformed=note('https://example.test/%ZZ','safe',{start:'valid quote'});
 assert.deepEqual(searchNotes([malformed],indexNotes([malformed]),searchTerms('%zz')),[malformed]);
});
