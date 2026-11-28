import hiddenIcon from '../assets/comment-hidden.svg?raw';
import markerIcon from '../assets/comment-marker.svg?raw';
import expandedIcon from '../assets/message-text.svg?raw';
import { COMMENT_DISPLAY_LABELS, type CommentDisplayMode } from './display';
export const displayOptions: {value: CommentDisplayMode; label: string; icon: string}[] = [
  {value: 'hidden', label: COMMENT_DISPLAY_LABELS.hidden, icon: hiddenIcon},
  {value: 'markers', label: COMMENT_DISPLAY_LABELS.markers, icon: markerIcon},
  {value: 'expanded', label: COMMENT_DISPLAY_LABELS.expanded, icon: expandedIcon},
];
