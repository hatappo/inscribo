import assert from 'node:assert/strict';
import {test} from 'node:test';
import {noteTags,splitNoteTags,indexTags,filterTags,tagSuggestions,tagQuery} from '../extension/comments/tags.ts';
test('Tags are only the final run of separate hashtags; Unicode, width, case and duplicates are normalized',()=>{
  assert.deepEqual(noteTags('Read #inline later\n#Work #日本語 ＃ｗｏｒｋ #cafe\u0301 #to-do'),[
    {key:'work',label:'Work'},{key:'日本語',label:'日本語'},{key:'café',label:'café'},{key:'to-do',label:'to-do'},
  ]);
  for(const body of ['See https://example.test/#work','C#','# heading','text #work,','text #work later','#','  ']) assert.deepEqual(noteTags(body),[],body);
  assert.deepEqual(noteTags('#123 #_todo'),[{key:'123',label:'123'},{key:'_todo',label:'_todo'}]);
});
test('Tag matches are exact AND conditions; suggestions count each scoped note once and update with records',()=>{
  const records=[{url:'a',comment:'One #Work #ideas #work'},{url:'b',comment:'Two #workshop'},{url:'c',comment:'Three #work'}];
  const index=indexTags(records);
  assert.equal(filterTags(records,index,[]),records);
  assert.deepEqual(filterTags(records,index,['work']),[records[0],records[2]]);
  assert.deepEqual(filterTags(records,index,['work','ideas']),[records[0]]);
  assert.deepEqual(filterTags(records,index,['missing']),[]);
  assert.deepEqual(tagSuggestions([records[0],records[2]],index),[{key:'ideas',label:'ideas',count:1},{key:'work',label:'Work',count:2}]);
  assert.deepEqual(filterTags([{url:'a',comment:'No tags now'}],indexTags([{url:'a',comment:'No tags now'}]),['work']),[]);
});
test('Tag suggestions track the token at the caret without treating URL fragments or punctuation as tags',()=>{
  assert.deepEqual(tagQuery('meeting #work tomorrow',11),{start:8,end:13,term:'wo'});
  assert.deepEqual(tagQuery('＃日本',3),{start:0,end:3,term:'日本'});
  assert.deepEqual(tagQuery('#',1),{start:0,end:1,term:''});
  for(const value of ['https://test/#work','C#','word','#word!']) assert.equal(tagQuery(value,value.length),null,value);
});


test('List previews separate all trailing tags without changing prose or stored text',()=>{
  const source='A note with #inline prose\n\n#Work  #ideas\n＃日本語  ';
  assert.deepEqual(splitNoteTags(source),{
    body:'A note with #inline prose',
    tags:[{key:'work',label:'Work'},{key:'ideas',label:'ideas'},{key:'日本語',label:'日本語'}],
  });
  assert.deepEqual(splitNoteTags('Only prose  '),{body:'Only prose  ',tags:[]});
  assert.deepEqual(splitNoteTags('#work #ideas'),{body:'',tags:[{key:'work',label:'work'},{key:'ideas',label:'ideas'}]});
});

test('Emoji hashtags never truncate earlier tags and support modifiers, flags and joined sequences',()=>{
  const symbols=["😀", "👍🏽", "🇯🇵", "👨‍👩‍👧‍👦", "1️⃣", "❤️", "☕️"];
  for(const emoji of symbols) {
    const body='Example #foo #'+emoji+' #last';
    assert.deepEqual(noteTags(body).map(tag=>tag.key),['foo',emoji,'last']);
    assert.equal(splitNoteTags(body).body,'Example');
    const query='text #'+emoji;
    assert.deepEqual(tagQuery(query,query.length),{start:5,end:query.length,term:emoji});
  }
});
