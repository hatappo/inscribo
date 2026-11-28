import {browser} from 'wxt/browser';
import {COMMENT_DISPLAY_KEY, readCommentDisplayMode, type CommentDisplayMode} from './display';
import {recordTutorialEvent} from './onboarding';
/** Used by explicit display controls, not automatic reveal when opening a note. */
export async function changeDisplayMode(mode: CommentDisplayMode) {
  const previous = readCommentDisplayMode((await browser.storage.local.get(COMMENT_DISPLAY_KEY))[COMMENT_DISPLAY_KEY]);
  await browser.storage.local.set({[COMMENT_DISPLAY_KEY]: mode});
  return {tutorialWarning: previous !== mode && !await recordTutorialEvent(browser.storage.local, 'changedVisibility')};
}
