export const COMMENT_DISPLAY_KEY = 'commentDisplayMode';
export const COMMENT_DISPLAY_MODES = ['hidden', 'markers', 'expanded'] as const;
export type CommentDisplayMode = typeof COMMENT_DISPLAY_MODES[number];
/** Action labels shared by menus, tooltips and the tutorial. */
export const COMMENT_DISPLAY_LABELS: Record<CommentDisplayMode, string> = {
  hidden: 'Hide comments', markers: 'Show comment markers', expanded: 'Show comment text',
};
export function isCommentDisplayMode(value: unknown): value is CommentDisplayMode {
  return typeof value === 'string' && COMMENT_DISPLAY_MODES.some(mode => mode === value);
}
export function readCommentDisplayMode(value: unknown): CommentDisplayMode {
  return isCommentDisplayMode(value) ? value : 'markers';
}
