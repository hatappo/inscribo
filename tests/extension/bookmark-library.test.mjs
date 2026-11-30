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
  const opened = context.waitForEvent('page');
  await card.getByRole('link', {name:'Home'}).click();
  await (await opened).waitForURL('https://reading.example.test/Home');
  await card.getByRole('button', {name:'View folder'}).click();
  await view.getByRole('link', {name:'Manual'}).waitFor();
  const search = view.getByRole('searchbox');
  await search.fill('ＳＰＥＣ');
  await view.getByRole('link', {name:/Spec.*Project A › Archive/}).waitFor();
  assert.equal(await view.getByRole('link').count(), 2);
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
  await panel.locator('#privacy-toggle').click();
  await view.waitFor({state:'detached'});
  await panel.locator('#privacy-toggle').dblclick();
  await view.getByRole('link', {name:/Spec.*Project B/}).waitFor();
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
