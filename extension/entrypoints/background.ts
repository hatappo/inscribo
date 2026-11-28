import { browser } from 'wxt/browser';
import { setupToolbar } from '../comments/toolbar';
import { setupCommentBackground } from '../comments/background';
import { defineBackground } from 'wxt/utils/define-background';
export default defineBackground(() => {
  setupCommentBackground();
  setupToolbar();
  browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {
    console.warn('SIDE_PANEL_UNAVAILABLE');
  });
});
