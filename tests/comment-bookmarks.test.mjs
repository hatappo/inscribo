import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBookmarkCommentStore, commentTitle, commentBody, COMMENT_FOLDER_KEY, LEGACY_COMMENT_PREFIX} from '../extension/comments/bookmark-store.ts';
import {createBookmarkTransfer} from '../extension/comments/bookmark-transfer.ts';
import {bookmarkHtml, validateTree, importableUrl, TRANSFER_ERRORS} from '../extension/comments/bookmark-html.ts';
const note = (text = 'A note', suffix = 'quote') => ({url: 'https://example.test/#:~:text=' + suffix, comment: text, updatedAt: '2026-11-28T00:00:00.000Z'});
function fixture() {
  const root = {id:'0', title:'', children:[{id:'2',parentId:'0',title:'Other bookmarks',folderType:'other',children:[]}]};
  const saved = {}, state = {permission:true, creates:0, failAt:0, rewrite:null};
  let next = 10;
  const flat = node => [node,...(node.children??[]).flatMap(flat)];
  const find = id => flat(root).find(node=>node.id===id);
  const api = {
    hasPermission: async()=>state.permission,
    storage: {get:async()=>structuredClone(saved),set:async values=>Object.assign(saved,values),remove:async keys=>keys.forEach(key=>delete saved[key])},
    bookmarks: {
      getTree:async()=>structuredClone([root]),
      getSubTree:async id=>{const node=find(id);if(!node)throw Error('Missing');return structuredClone([node]);},
      create:async values=>{if(++state.creates===state.failAt)throw Error('Temporary error');const node={...values,id:String(next++),dateAdded:1,...(!values.url?{children:[]}: {})};find(values.parentId).children.push(node);if(state.rewrite)state.rewrite(node);return structuredClone(node);},
      update:async(id,values)=>Object.assign(find(id),values),
      remove:async id=>{const node=find(id),parent=find(node.parentId);parent.children=parent.children.filter(child=>child.id!==id);},
    },
  };
  return {store:createBookmarkCommentStore(api),api,saved,state,root,find};
}
test('Bookmark titles round-trip plain text and the intentional two-space convention',()=>{
  assert.equal(commentTitle('日本語\r\nNext\tline\rLast\n🙂'),'日本語  Next line  Last  🙂');
  assert.equal(commentBody(commentTitle('First\nSecond\n\nLast')),'First\nSecond\n\nLast');
  assert.equal(commentBody('Literal  spaces'),'Literal\nspaces');
});
test('Setup adopts a single existing inscribo folder; folder IDs survive renames and moves',async()=>{
  const f=fixture(), existing=await f.api.bookmarks.create({parentId:'2',title:'inscribo'});
  const result=await f.store.setup();assert.deepEqual(result.choices,[]);assert.equal(f.saved[COMMENT_FOLDER_KEY],existing.id);
  await f.store.setup(existing.id);const other=await f.api.bookmarks.create({parentId:'2',title:'Elsewhere'});
  const folder=f.find(existing.id);f.find('2').children=f.find('2').children.filter(node=>node.id!==folder.id);other.children=[];f.find(other.id).children.push(folder);folder.parentId=other.id;folder.title='My notes';
  assert.equal((await f.store.read()).storage.folder.title,'My notes');
  const before=f.state.creates;await f.store.setup();assert.equal(f.state.creates,before);
  await f.api.bookmarks.remove(folder.id);assert.equal((await f.store.read()).storage.state,'missing');
  await assert.rejects(f.store.write('save',note(),null),/folder is missing/);assert.equal(f.state.creates,before);
});
test('Creating a separate inscribo folder preserves a namesake and unrelated bookmarks',async()=>{
  const f=fixture();const old=await f.api.bookmarks.create({parentId:'2',title:'inscribo'});
  await f.api.bookmarks.create({parentId:old.id,title:'Normal bookmark',url:'https://example.test/'});
  await f.store.setup('new');assert.notEqual(f.saved[COMMENT_FOLDER_KEY],old.id);assert.equal(f.find(old.id).children.length,1);
});
test('CRUD uses content revisions, detects external edits/deletions and ignores unrelated URLs',async()=>{
  const f=fixture();await f.store.setup();await f.store.write('save',note('One\nTwo'),null);
  const first=(await f.store.read()).records[0];assert.equal(first.comment,'One\nTwo');
  const node=f.find(f.saved[COMMENT_FOLDER_KEY]).children[0];assert.equal(node.title,'One  Two');
  await f.api.bookmarks.update(node.id,{title:'External edit'});
  await assert.rejects(f.store.write('save',note('Overwrite'),first.revision),/another window/);
  const current=(await f.store.read()).records[0];await f.store.write('save',note('Updated'),current.revision);
  await f.api.bookmarks.create({parentId:f.saved[COMMENT_FOLDER_KEY],title:'Ordinary bookmark',url:'https://example.test/'});
  await f.api.bookmarks.create({parentId:f.saved[COMMENT_FOLDER_KEY],title:'Unsafe',url:'javascript:alert(1)'});
  assert.equal((await f.store.read()).records.length,1);
  await f.store.write('delete',note(),(await f.store.read()).records[0].revision);assert.equal((await f.store.read()).records.length,0);
  await assert.rejects(f.store.write('save',note(),current.revision),/another window/);
});
test('Duplicate URLs block writes, including in nested folders',async()=>{
  const f=fixture();await f.store.setup();await f.store.write('save',note(),null);
  const record=(await f.store.read()).records[0],sub=await f.api.bookmarks.create({parentId:f.saved[COMMENT_FOLDER_KEY],title:'nested'});
  await f.api.bookmarks.create({parentId:sub.id,url:record.url,title:'Duplicate'});
  assert.equal((await f.store.read()).storage.duplicateCount,1);
  await assert.rejects(f.store.write('delete',record,record.revision),/Multiple bookmarks/);
});
test('Permission denial cannot read bookmarks or create a folder; revocation empties native records',async()=>{
  const f=fixture();f.state.permission=false;assert.equal((await f.store.read()).storage.state,'permission');
  await assert.rejects(f.store.setup(),/not granted/);assert.equal(f.state.creates,0);
  f.state.permission=true;await f.store.setup();await f.store.write('save',note(),null);
  f.state.permission=false;assert.deepEqual((await f.store.read()).records,[]);await assert.rejects(f.store.write('delete',note(),null),/not granted/);
});
test('Migration verifies copies before deleting local originals and leaves unrelated storage alone',async()=>{
  const f=fixture(),record=note('Old\nNote');f.saved[LEGACY_COMMENT_PREFIX+record.url]=record;f.saved.languagePreference='ja';
  assert.deepEqual((await f.store.read()).records,[record]);await f.store.setup();await f.store.migrate();
  assert.equal(f.saved[LEGACY_COMMENT_PREFIX+record.url],undefined);assert.equal(f.saved.languagePreference,'ja');
  assert.equal((await f.store.read()).records[0].comment,record.comment);assert.equal((await f.store.read()).storage.legacyCount,0);
});
test('Partial migration failure retains every original and retry reuses verified copies',async()=>{
  const f=fixture();for(const record of [note('First','one'),note('Second','two')])f.saved[LEGACY_COMMENT_PREFIX+record.url]=record;
  await f.store.setup();f.state.failAt=f.state.creates+2;await assert.rejects(f.store.migrate(),/Temporary/);
  assert.equal((await f.store.read()).storage.legacyCount,2);await f.store.migrate();
  assert.equal((await f.store.read()).storage.legacyCount,0);assert.equal((await f.store.read()).records.length,2);
});
test('Migration conflicts and failed readback never remove old comments',async()=>{
  const f=fixture(),record=note();f.saved[LEGACY_COMMENT_PREFIX+record.url]=record;await f.store.setup();
  const node=await f.api.bookmarks.create({parentId:f.saved[COMMENT_FOLDER_KEY],title:'Different',url:record.url});
  await assert.rejects(f.store.migrate(),/conflicts/);assert.deepEqual(f.saved[LEGACY_COMMENT_PREFIX+record.url],record);
  await f.api.bookmarks.remove(node.id);f.state.rewrite=node=>{node.title='Truncated';};
  await assert.rejects(f.store.migrate(),/could not be verified/);assert.deepEqual(f.saved[LEGACY_COMMENT_PREFIX+record.url],record);
});
test('An edit to local originals during migration also prevents their deletion',async()=>{
  const f=fixture(),record=note();f.saved[LEGACY_COMMENT_PREFIX+record.url]=record;await f.store.setup();
  f.state.rewrite=()=>{f.saved[LEGACY_COMMENT_PREFIX+record.url]={...record,comment:'Changed'};};
  await assert.rejects(f.store.migrate(),/could not be verified/);assert.equal(f.saved[LEGACY_COMMENT_PREFIX+record.url].comment,'Changed');
});

test('Multiple inscribo folders require a choice; existing counts include all descendant bookmarks',async()=>{
  const f=fixture();const first=await f.api.bookmarks.create({parentId:'2',title:'inscribo'});
  const second=await f.api.bookmarks.create({parentId:'2',title:'inscribo'});
  const nested=await f.api.bookmarks.create({parentId:second.id,title:'example.test'});
  await f.api.bookmarks.create({parentId:nested.id,title:'Comment',url:note().url});
  await f.api.bookmarks.create({parentId:nested.id,title:'Ordinary bookmark',url:'https://example.test/'});
  assert.equal((await f.store.setup()).choices.length,2);assert.equal(f.saved[COMMENT_FOLDER_KEY],undefined);
  const result=await f.store.setup(second.id);assert.equal(result.existingCount,2);assert.equal(f.saved[COMMENT_FOLDER_KEY],second.id);
  assert.equal(f.find(first.id).children.length,0);assert.equal((await f.store.read()).records.length,1);
});

test('Nested comments are flat; moving a note preserves its revision and editing preserves its location',async()=>{
  const f=fixture();await f.store.setup();await f.store.write('save',note('Root note'),null);
  const root=f.find(f.saved[COMMENT_FOLDER_KEY]),node=root.children[0],before=(await f.store.read()).records[0];
  const sub=await f.api.bookmarks.create({parentId:root.id,title:'example.test'});
  const deeper=await f.api.bookmarks.create({parentId:sub.id,title:'Articles'});
  root.children=root.children.filter(child=>child.id!==node.id);f.find(deeper.id).children.push(node);node.parentId=deeper.id;
  assert.deepEqual((await f.store.read()).records,[before]);
  await f.store.write('save',note('Updated in place'),before.revision);
  assert.equal(node.parentId,deeper.id);assert.equal(node.title,'Updated in place');
  await f.store.write('save',note('New root note','another'),null);
  assert.equal(root.children.filter(child=>child.url).length,1);
  const records=(await f.store.read()).records;assert.equal(records.length,2);
  await f.store.write('delete',note(),records.find(record=>record.url===node.url).revision);
  assert.equal(f.find(deeper.id).children.length,0);assert.equal((await f.store.read()).records.length,1);
});

test('Initialization seeds one example only in an empty folder and never restores a deleted example',async()=>{
  const f=fixture();await f.store.setup(undefined,note('Example'));
  assert.equal((await f.store.read()).records.length,1);
  await f.store.setup(undefined,note('Example'));assert.equal((await f.store.read()).records.length,1);
  const record=(await f.store.read()).records[0];await f.store.write('delete',record,record.revision);
  await f.store.setup(undefined,note('Example'));assert.equal((await f.store.read()).records.length,0);
  const g=fixture();const folder=await g.api.bookmarks.create({parentId:'2',title:'inscribo'});
  await g.api.bookmarks.create({parentId:folder.id,url:'https://example.test/',title:'Ordinary bookmark'});
  await g.store.setup(undefined,note('Example'));assert.equal(g.find(folder.id).children.length,1);
  const h=fixture();h.saved[LEGACY_COMMENT_PREFIX+note().url]=note('Legacy');
  await h.store.setup(undefined,note('Example'));await h.store.migrate();
  assert.deepEqual((await h.store.read()).records.map(item=>item.comment),['Legacy']);
});

test('Interrupted example creation and folder selection can be retried without duplicates',async()=>{
  const f=fixture();f.state.failAt=2;
  await assert.rejects(f.store.setup(undefined,note('Example')),/Temporary error/);
  assert.equal(f.saved[COMMENT_FOLDER_KEY],undefined);
  f.state.failAt=0;await f.store.setup(undefined,note('Example'));
  assert.equal((await f.store.read()).records.length,1);
  const g=fixture();const set=g.api.storage.set;let fail=true;
  g.api.storage.set=async values=>{if(fail)throw Error('Storage unavailable');return set(values);};
  await assert.rejects(g.store.setup(undefined,note('Example')),/Storage unavailable/);
  fail=false;await g.store.setup(undefined,note('Example'));
  assert.equal((await g.store.read()).records.length,1);
});


test('Bookmark HTML export preserves the whole selected subtree and escapes text and URLs',async()=>{
  const f=fixture();await f.store.setup();const parentId=f.saved[COMMENT_FOLDER_KEY];
  const sub=await f.api.bookmarks.create({parentId,title:'日本語 & <folder>'});
  await f.api.bookmarks.create({parentId:sub.id,title:'Line one  Line two #😀 <img onerror="bad">',url:note().url+'&x="<'});
  await f.api.bookmarks.create({parentId:sub.id,title:'Empty'});
  await f.api.bookmarks.create({parentId:'2',title:'Unrelated',url:'https://unrelated.test/'});
  const html=bookmarkHtml(await f.store.folderTree());
  assert.match(html,/NETSCAPE-Bookmark-file-1/);assert.match(html,/charset=UTF-8/);
  assert.match(html,/DATA-INSCRIBO-ROOT="true"/);assert.match(html,/日本語 &amp; &lt;folder&gt;/);
  assert.match(html,/Line one  Line two #😀 &lt;img onerror=&quot;bad&quot;&gt;/);
  assert.match(html,/&amp;x=&quot;&lt;/);assert.match(html,/>Empty<\/H3>/);assert.doesNotMatch(html,/Unrelated/);
});
test('HTML import adds nested and empty folders, merges names and globally skips identical URLs',async()=>{
  const f=fixture();await f.store.setup();const transfer=createBookmarkTransfer(f.api.bookmarks,f.store.folderTree);
  const nodes=[{title:'Domain',children:[{title:'First  second',url:note().url},{title:'Empty',children:[]}]},{title:'Same elsewhere',children:[{title:'First  second',url:note().url}]}];
  const preview=await transfer.preview(nodes);assert.equal(preview.additions,1);assert.equal(preview.identical,1);assert.equal(preview.folders,3);
  const before=f.state.creates;assert.equal((await f.store.folderTree()).children.length,0);
  const result=await transfer.apply(nodes,preview.revision,{});assert.deepEqual(result,{added:1,updated:0,skipped:1});
  assert.equal((await f.store.read()).records[0].comment,'First\nsecond');
  const tree=await f.store.folderTree();assert.equal(tree.children[0].children[1].title,'Empty');
  const again=await transfer.preview(nodes);assert.equal(again.additions,0);assert.equal(again.identical,2);assert.equal(again.folders,0);
  const after=f.state.creates;await transfer.apply(nodes,again.revision,{});assert.equal(f.state.creates,after);assert.ok(after>before);
});
test('Import conflicts default to keep; explicit replacement keeps the existing folder and verifies the preview',async()=>{
  const f=fixture();await f.store.setup();await f.store.write('save',note('Old'),null);
  const transfer=createBookmarkTransfer(f.api.bookmarks,f.store.folderTree),nodes=[{title:'New folder',children:[{title:'New',url:note().url}]}];
  let preview=await transfer.preview(nodes);assert.equal(preview.conflicts.length,1);
  await transfer.apply(nodes,preview.revision,{});assert.equal((await f.store.read()).records[0].comment,'Old');
  preview=await transfer.preview(nodes);const conflict=preview.conflicts[0];
  await transfer.apply(nodes,preview.revision,{[conflict.key]:conflict.incoming[0].id});
  assert.equal((await f.store.read()).records[0].comment,'New');assert.equal((await f.store.folderTree()).children[0].parentId,f.saved[COMMENT_FOLDER_KEY]);
  preview=await transfer.preview(nodes);await f.api.bookmarks.create({parentId:f.saved[COMMENT_FOLDER_KEY],title:'External',url:'https://external.test/'});
  const before=f.state.creates;await assert.rejects(transfer.apply(nodes,preview.revision,{}),{message:TRANSFER_ERRORS.stale});assert.equal(f.state.creates,before);
});
test('Different imported titles for one URL require a choice; duplicate destination URLs cannot be overwritten',async()=>{
  const f=fixture();await f.store.setup();const transfer=createBookmarkTransfer(f.api.bookmarks,f.store.folderTree);
  const nodes=[{title:'One',url:note().url},{title:'Two',url:note().url}];
  let preview=await transfer.preview(nodes);assert.equal(preview.additions,0);assert.equal(preview.conflicts.length,1);
  await transfer.apply(nodes,preview.revision,{});assert.equal((await f.store.read()).records.length,0);
  await transfer.apply(nodes,preview.revision,{[preview.conflicts[0].key]:'1'});assert.equal((await f.store.read()).records[0].comment,'Two');
  await f.api.bookmarks.create({parentId:f.saved[COMMENT_FOLDER_KEY],title:'Duplicate',url:note().url});
  preview=await transfer.preview([{title:'Third',url:note().url}]);assert.equal(preview.conflicts[0].blocked,true);
  await assert.rejects(transfer.apply([{title:'Third',url:note().url}],preview.revision,{[preview.conflicts[0].key]:'0'}),{message:TRANSFER_ERRORS.invalid});
});
test('Import validates untrusted trees and URLs and requires current bookmark permission',async()=>{
  assert.equal(importableUrl('https://example.test/#:~:text=quote'),true);
  for(const url of ['javascript:alert(1)','data:text/html,x','java\nscript:alert(1)','/relative','https://example.test/ bad'])assert.equal(importableUrl(url),false);
  for(const nodes of [{},[{title:7}],[{title:'X',url:7}],[{title:'X',url:'https://x.test/',children:[]}]])assert.throws(()=>validateTree(nodes));
  assert.throws(()=>validateTree(Array.from({length:5001},()=>({title:'X',url:'https://x.test/'}))),{message:TRANSFER_ERRORS.size});
  let deep=[];for(let i=0;i<34;i++)deep=[{title:'Deep',children:deep}];assert.throws(()=>validateTree(deep),{message:TRANSFER_ERRORS.size});
  const f=fixture();await f.store.setup();const transfer=createBookmarkTransfer(f.api.bookmarks,f.store.folderTree);
  const nodes=[{title:'Unsafe',url:'javascript:alert(1)'},{title:'Regular',url:'https://example.test/'}];
  const preview=await transfer.preview(nodes);assert.equal(preview.unsupported,1);assert.equal(preview.additions,1);
  f.state.permission=false;await assert.rejects(transfer.apply(nodes,preview.revision,{}),/not granted/);
});
test('A partial import can be reviewed and retried without duplicating successful entries',async()=>{
  const f=fixture();await f.store.setup();const transfer=createBookmarkTransfer(f.api.bookmarks,f.store.folderTree);
  const nodes=[{title:'One',url:note('','one').url},{title:'Two',url:note('','two').url}];
  let preview=await transfer.preview(nodes);f.state.failAt=f.state.creates+2;
  await assert.rejects(transfer.apply(nodes,preview.revision,{}),{message:TRANSFER_ERRORS.partial});
  assert.equal((await f.store.read()).records.length,1);f.state.failAt=0;preview=await transfer.preview(nodes);
  assert.equal(preview.identical,1);assert.equal(preview.additions,1);await transfer.apply(nodes,preview.revision,{});
  assert.equal((await f.store.read()).records.length,2);
});
test('Ambiguous destination folders and changed folder selection fail before any write',async()=>{
  const f=fixture();await f.store.setup();const parentId=f.saved[COMMENT_FOLDER_KEY];
  for(let i=0;i<2;i++)await f.api.bookmarks.create({parentId,title:'Same'});
  const transfer=createBookmarkTransfer(f.api.bookmarks,f.store.folderTree),nodes=[{title:'New',url:'https://new.test/'},{title:'Same',children:[]}];
  const preview=await transfer.preview(nodes),before=f.state.creates;
  await assert.rejects(transfer.apply(nodes,preview.revision,{}),{message:TRANSFER_ERRORS.folders});assert.equal(f.state.creates,before);
  const other=await f.api.bookmarks.create({parentId:'2',title:'Other'});f.saved[COMMENT_FOLDER_KEY]=other.id;
  await assert.rejects(transfer.apply(nodes,preview.revision,{}),{message:TRANSFER_ERRORS.stale});
});
