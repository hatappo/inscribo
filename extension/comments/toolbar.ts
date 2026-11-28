import {browser} from 'wxt/browser';
import {COMMENT_DISPLAY_KEY, COMMENT_DISPLAY_MODES, COMMENT_DISPLAY_LABELS, readCommentDisplayMode, type CommentDisplayMode} from './display';
import {changeDisplayMode} from './display-setting';
import {i18n, type Language} from '../i18n.js';

const stateLabels = {hidden: 'Notes hidden', markers: 'Note markers visible', expanded: 'Note text visible'};
const menuId = (mode: CommentDisplayMode) => 'inscribo-display-' + mode;
async function updateMenu(mode: CommentDisplayMode, lang: Language) {
  for (const value of COMMENT_DISPLAY_MODES) {
    const id = menuId(value);
    const properties = {type: 'radio' as const, contexts: ['action'] as ['action'], title: i18n.t(COMMENT_DISPLAY_LABELS[value], lang), checked: value === mode};
    try { await browser.contextMenus.update(id, properties); }
    catch {
      // Menu entries survive service-worker restarts; create only missing entries.
      await new Promise<void>((resolve, reject) => {
        browser.contextMenus.create({id, ...properties}, () => {
          const error = browser.runtime.lastError;
          if (error) reject(new Error(error.message)); else resolve();
        });
      });
    }
  }
}
/** Icon and action-menu selection reflect the same global visibility preference. */
export function setupToolbar() {
  let queue = Promise.resolve();
  const update = () => {
    // Serialize updates, and read the latest preference when each update starts.
    queue = queue.then(async () => {
      const saved = await browser.storage.local.get([COMMENT_DISPLAY_KEY, 'languagePreference']);
      const mode = readCommentDisplayMode(saved[COMMENT_DISPLAY_KEY]);
      const lang = i18n.resolve(saved.languagePreference, await browser.i18n.getAcceptLanguages());
      await browser.action.setIcon({path: Object.fromEntries([16, 32, 48, 128].map(size => [size, `icons/${mode}-${size}.png`]))});
      await browser.action.setTitle({title: 'Inscribo · ' + i18n.t(stateLabels[mode], lang)});
      await updateMenu(mode, lang);
    }).catch(() => { console.warn('TOOLBAR_UPDATE_FAILED'); });
  };
  browser.contextMenus.onClicked.addListener(info => {
    const mode = COMMENT_DISPLAY_MODES.find(value => menuId(value) === info.menuItemId);
    if (!mode) return;
    void changeDisplayMode(mode).catch(() => {
      console.warn('DISPLAY_MODE_SAVE_FAILED');
      update(); // Restore the radio selection if persisting the preference failed.
    });
  });
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes[COMMENT_DISPLAY_KEY] || changes.languagePreference)) update();
  });
  browser.runtime.onInstalled.addListener(update);
  browser.runtime.onStartup.addListener(update);
  update();
}
