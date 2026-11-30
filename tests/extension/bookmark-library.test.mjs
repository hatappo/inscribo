import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setup} from './fixtures.mjs';

test('Folder cards preserve native order, navigate arbitrary depths, and search only the current subtree', {timeout:45000}, async t => {
  const {panel, worker, context} = await setup(t, 'en-US', false);
  await panel.setViewportSize({width:320, height:740});
  const ids = await worker.evaluate(async () => {
    const [root] = await chrome.bookmarks.getTree();
    const bar = root.children.find(node => node.folderType === 'bookmarks-bar');
    const create = (parentId, title, url) => chrome.bookmarks.create({parentId, title, url});
    const work = await create(bar.id, 'Work');
    const a = await create(work.id, 'Project A');
    const b = await create(work.id, 'Project B');
    const deep = await create(a.id, 'Archive');
    const spec = await create(deep.id, 'Spec', 'https://reading.example.test/a');
    await create(b.id, 'Spec', 'https://reading.example.test/b');
    await create(bar.id, 'Spec elsewhere', 'https://reading.example.test/c');
    for (const title of ['Home', 'News', 'Manual']) await create(work.id, title, 'https://reading.example.test/' + title);
    await create(a.id, 'Script bookmark', 'javascript:void(0)');
    return {work:work.id, deep:deep.id, spec:spec.id, b:b.id};
  });
  await panel.getByRole('button', {name:'Bookmarks', exact:true}).click();
  const view = panel.locator('.library');
  const card = view.locator('.folder-card').filter({has:panel.getByRole('heading', {name:'Work',exact:true})});
  await card.getByRole('link', {name:'Home'}).waitFor();
  // Both tooltips must sit below their trigger even near the panel's right edge.
  for (const [button, hint] of [
    [panel.getByRole('banner').getByRole('button', {name:'Refresh'}), 'Refresh notes and bookmarks'],
    [view.getByRole('button', {name:'Manage bookmarks'}), 'Manage bookmarks'],
  ]) {
    await button.hover();
    const tooltip = panel.getByRole('tooltip', {name:hint,exact:true});
    await tooltip.waitFor();
    await panel.waitForFunction(id => {
      const trigger = document.getElementById(id);
      const tip = document.getElementById(trigger.getAttribute('aria-describedby'))?.getBoundingClientRect();
      const anchor = trigger.getBoundingClientRect();
      return tip && tip.top >= anchor.bottom && tip.top <= anchor.bottom + 12 &&
        tip.left <= anchor.right && tip.right >= anchor.left && tip.left >= 0 && tip.right <= innerWidth;
    }, await button.getAttribute('id'));
    await panel.mouse.move(0,0);
    await tooltip.waitFor({state:'hidden'});
  }
  assert.deepEqual((await card.getByRole('link').allTextContents()).map(title => title.trim()), ['Home','News']);
  await card.getByRole('link', {name:'Home'}).hover();
  await panel.getByRole('tooltip', {name:'https://reading.example.test/Home',exact:true}).waitFor();
  const opened = context.waitForEvent('page');
  await card.getByRole('link', {name:'Home'}).click();
  await (await opened).waitForURL('https://reading.example.test/Home');
  await card.getByRole('button', {name:'View folder'}).click();
  await view.getByRole('link', {name:'Manual'}).waitFor();
  const search = view.getByRole('searchbox');
  await search.fill('ＳＰＥＣ');
  await view.getByRole('link', {name:/Spec.*Project A › Archive/}).waitFor();
  assert.equal(await view.getByRole('link').count(), 2);
  for (const [project, url] of [['Project A', 'a'], ['Project B', 'b']]) {
    await view.getByRole('link', {name:new RegExp('Spec.*' + project)}).hover();
    await panel.getByRole('tooltip', {name:'https://reading.example.test/' + url,exact:true}).waitFor();
  }
  // A failed native read must offer a retry that keeps the current folder and query.
  await panel.evaluate(() => {
    const getTree = chrome.bookmarks.getTree.bind(chrome.bookmarks);
    chrome.bookmarks.getTree = () => {
      chrome.bookmarks.getTree = getTree;
      return Promise.reject(new Error('Bookmark read unavailable'));
    };
  });
  await panel.getByRole('banner').getByRole('button', {name:'Refresh',exact:true}).click();
  await view.getByRole('alert').filter({hasText:'Could not load bookmarks.'}).waitFor();
  await panel.getByRole('banner').getByRole('button', {name:'Refresh',exact:true}).click();
  await panel.getByText('Notes and bookmarks refreshed.', {exact:true}).waitFor();
  await view.getByRole('heading', {name:'Work',exact:true}).waitFor();
  assert.equal(await search.inputValue(), 'ＳＰＥＣ');
  assert.equal(await view.getByRole('link').count(), 2);
  await search.fill('');
  await view.getByRole('button', {name:'Archive',exact:true}).click();
  await view.getByRole('heading', {name:'Archive',exact:true}).waitFor();
  await worker.evaluate(async ({deep,b,spec}) => {
    await chrome.bookmarks.move(deep, {parentId:b});
    await chrome.bookmarks.update(spec, {title:'Updated spec'});
  }, ids);
  await view.getByRole('link', {name:'Updated spec'}).waitFor();
  await view.getByRole('navigation').getByRole('button', {name:'Project B'}).waitFor();
  await view.getByRole('navigation').getByRole('button', {name:'Work'}).click();
  await view.getByRole('button', {name:'Project A',exact:true}).click();
  await view.getByText('Script bookmark', {exact:true}).waitFor();
  assert.equal(await view.getByRole('link', {name:'Script bookmark'}).count(), 0);
  await search.fill('missing');
  await view.getByText('No matching bookmarks.').waitFor();
  assert.equal(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.equal(await worker.evaluate(async () => (await chrome.storage.local.get('commentBookmarkFolderId')).commentBookmarkFolderId), undefined);
});

test('Search controls match and the breadcrumb row keeps its height at every folder depth', async t => {
  const {panel, worker} = await setup(t);
  await panel.setViewportSize({width:320, height:740});
  const longName = 'Reference material for an unusually long research project';
  await worker.evaluate(async longName => {
    const {commentBookmarkFolderId:parentId} = await chrome.storage.local.get('commentBookmarkFolderId');
    await chrome.bookmarks.create({parentId, title:'Note', url:'https://reading.example.test/#:~:text=note'});
    const [root] = await chrome.bookmarks.getTree();
    const bar = root.children.find(node => node.folderType === 'bookmarks-bar');
    const folder = await chrome.bookmarks.create({parentId:bar.id, title:longName});
    const child = await chrome.bookmarks.create({parentId:folder.id, title:'Archive'});
    await chrome.bookmarks.create({parentId:child.id, title:'Reading', url:'https://reading.example.test/article?q=one#two'});
  }, longName);
  await panel.locator('#note-search').waitFor();
  const searchStyle = element => {
    const style = getComputedStyle(element);
    return [style.height, style.border, style.borderRadius, style.backgroundColor, style.padding,
      style.boxShadow, style.outlineStyle, style.outlineWidth, style.outlineOffset,
      style.outlineStyle === 'none' ? null : style.outlineColor];
  };
  const frame = panel.locator('.panel-search-control:visible');
  const noteStyle = await frame.evaluate(searchStyle);
  await panel.locator('#note-search').focus();
  const focusedNoteStyle = await frame.evaluate(searchStyle);
  await panel.getByRole('button', {name:'Bookmarks',exact:true}).click();
  const view = panel.locator('.library');
  const barName = await view.getByRole('heading', {level:1}).innerText();
  assert.deepEqual(await frame.evaluate(searchStyle), noteStyle);
  await view.getByRole('searchbox').focus();
  assert.deepEqual(await frame.evaluate(searchStyle), focusedNoteStyle);
  await view.getByRole('button', {name:'All bookmarks',exact:true}).click();
  const searchTop = () => frame.evaluate(element => element.getBoundingClientRect().top);
  const rootTop = await searchTop();
  assert.equal(await view.locator('.crumbs button').count(), 0);
  for (const name of [barName, longName, 'Archive']) {
    await view.getByRole('button', {name,exact:true}).click();
    await view.getByRole('heading', {name,exact:true,level:1}).waitFor();
    assert.equal(await searchTop(), rootTop);
  }
  assert.equal(await view.locator('.crumbs').evaluate(element => element.scrollWidth > element.clientWidth), true);
  const search = view.getByRole('searchbox');
  await search.fill('Reading');
  await view.getByRole('button', {name:'Clear search'}).click();
  assert.equal(await search.inputValue(), '');
  assert.equal(await search.evaluate(input => input === document.activeElement), true);
  await panel.keyboard.press('Tab');
  await panel.getByRole('tooltip', {name:'https://reading.example.test/article?q=one#two',exact:true}).waitFor();
});
