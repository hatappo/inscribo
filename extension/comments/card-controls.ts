import pencilIcon from '../assets/pencil.svg?raw';
import trashIcon from '../assets/trash.svg?raw';
import type { PageComment } from './anchor';
import type { CommentDisplayMode } from './display';
import { displayOptions } from './display-options';
export type PageAction = 'page-save' | 'page-delete' | 'page-display-mode' | 'page-create';
export type MutateComment = (operation: PageAction, record: PageComment, mode?: CommentDisplayMode) => Promise<void>;
export type CreationControls = {canSave: boolean; cancel: () => void; setup: () => void};
type Draft = {record: PageComment; body: string; editing: boolean; deleting: boolean; busy: boolean; error: string};

/** Drafts survive page reindexing and refreshes; their original revision detects conflicts. */
export function createCardControls(mutate: MutateComment) {
  const drafts = new Map<string, Draft>();
  const editors = new Map<string, (select: boolean) => void>();
  return {
    forget(url: string) { drafts.delete(url); editors.delete(url); },
    edit(url: string, select = false) { editors.get(url)?.(select); },
    dirty(url: string) { const state = drafts.get(url); return !!state && (state.busy || state.body !== state.record.comment); },
    prune(urls: Set<string>) { for (const url of drafts.keys()) if (!urls.has(url)) { drafts.delete(url); editors.delete(url); } },
    attach(bubble: HTMLElement, record: PageComment, mode: CommentDisplayMode, t: (key: string) => string, changed: () => void, close?: HTMLButtonElement, creation?: CreationControls) {
      const state = drafts.get(record.url) ?? {record, body: record.comment, editing: !!creation, deleting: false, busy: false, error: ''};
      drafts.set(record.url, state);
      if (!state.editing && !state.deleting && !state.busy) { state.record = record; state.body = record.comment; }
      const area = document.createElement('div'); area.className = 'card-controls'; bubble.append(area);
      const button = (label: string, action: () => void, icon?: string) => {
        const element = document.createElement('button'); element.type = 'button'; element.textContent = t(label); element.disabled = state.busy;
        if (icon) {
          element.className = 'icon-action'; element.innerHTML = icon;
          element.title = t(label); element.setAttribute('aria-label', t(label));
        }
        // Reject synthetic clicks dispatched by the host page into the open shadow tree.
        element.onclick = event => { if (event.isTrusted && !state.busy) action(); };
        return element;
      };
      async function run(operation: PageAction, nextMode?: CommentDisplayMode) {
        state.busy = true; state.error = ''; draw();
        try {
          await mutate(operation, {...state.record, comment: state.body, updatedAt: new Date().toISOString()}, nextMode);
          state.editing = false; state.deleting = false;
        } catch (error) { state.error = error instanceof Error ? error.message : 'Could not save or load comments. Please try again.'; }
        finally { state.busy = false; draw(); }
      }
      function draw() {
        area.replaceChildren();
        const body = bubble.querySelector<HTMLElement>('.body')!; body.hidden = state.editing;
        if (state.editing) {
          const input = document.createElement('textarea'); input.className = 'comment-input'; input.rows = 4; input.maxLength = 10000; input.value = state.body; input.disabled = state.busy; input.setAttribute('aria-label', t('Comment'));
          input.oninput = () => { state.body = input.value; const save = area.querySelector<HTMLButtonElement>('[data-save]'); if (save) save.disabled = state.busy || !state.body.trim() || !!creation && !creation.canSave; }; area.append(input);
        }
        if (state.deleting) { const prompt = document.createElement('p'); prompt.textContent = t('Delete this comment?'); area.append(prompt); }
        const actions = document.createElement('div'); actions.className = 'card-actions';
        if (state.deleting) {
          actions.append(button('Delete', () => { void run('page-delete'); }), button('Cancel', () => { state.deleting = false; state.error = ''; draw(); }));
        } else if (state.editing) {
          const save = button('Save comment', () => { void run(creation ? 'page-create' : 'page-save'); });
          save.dataset.save = '';
          save.disabled ||= !state.body.trim() || !!creation && !creation.canSave;
          actions.append(save, button('Cancel', () => { if (creation) { creation.cancel(); return; } state.editing = false; state.error = ''; state.record = record; state.body = record.comment; draw(); }));
          if (creation && !creation.canSave) {
            const hint = document.createElement('p'); hint.textContent = t('Initialize Inscribo before saving your first note.'); area.append(hint);
            area.append(button('Initialize Inscribo', creation.setup));
          }
        } else {
          actions.append(button('Edit', () => { state.editing = true; state.error = ''; draw(); area.querySelector('textarea')?.focus(); }, pencilIcon), button('Delete', () => { state.deleting = true; state.error = ''; draw(); }, trashIcon));
        }
        if (close && !state.editing && !state.deleting && !creation) actions.append(close);
        area.append(actions);
        const modes = document.createElement('div'); modes.className = 'display-modes'; modes.setAttribute('role', 'group'); modes.setAttribute('aria-label', t('Comment display'));
        for (const option of displayOptions) {
          const control = button(option.label, () => { void run('page-display-mode', option.value); });
          control.disabled ||= state.editing || state.deleting;
          control.innerHTML = option.icon; control.title = t(option.label); control.setAttribute('aria-label', t(option.label)); control.setAttribute('aria-pressed', String(option.value === mode));
          modes.append(control);
        }
        if (!state.editing && !state.deleting && !creation) area.append(modes);
        if (state.error) { const error = document.createElement('p'); error.className = 'error'; error.setAttribute('role', 'alert'); error.textContent = t(state.error); area.append(error); }
        changed();
      }
      editors.set(record.url, select => { state.editing = true; state.error = ''; draw(); requestAnimationFrame(() => { const input = area.querySelector('textarea'); input?.focus(); if (select) input?.select(); }); });
      draw();
      return () => state.editing || state.deleting || state.busy || !!state.error;
    },
  };
}
