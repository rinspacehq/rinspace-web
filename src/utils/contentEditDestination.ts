import type { FeedItem } from '@/services/feed';
import { onlineEditorProjectPath } from './onlineEditor';

type Work = Pick<FeedItem, 'id' | 'type' | 'authorUid' | 'authorId' | 'publishStatus' | 'authoringState' | 'book'>;

export function authoringIssue(item: Work) {
  if (item.authoringState === 'deleting') return 'deleting';
  if (item.authoringState === 'failed') return 'failed';
  if (item.authoringState === 'awaiting_activation') return 'activation';
  if (item.publishStatus === 'repository_pending' || item.authoringState === 'pending') return 'pending';
  if (item.authoringState && item.authoringState !== 'ready') return 'unavailable';
  return null;
}

// The public work ID, never a title, slug or internal Git repository ID.
export function contentEditDestination(item: Work, actor?: string) {
  if (!actor || actor !== (item.authorUid || item.authorId) || authoringIssue(item)) return null;
  if (item.type !== 'blog' && item.type !== 'book') return null;
  if (item.type === 'book') {
    if (item.book?.kind === 'copyrighted') return null;
    if (item.book?.pdfUrl) return { kind: 'pdf', href: `/books/${encodeURIComponent(item.id)}/edit` } as const;
    if (!item.book && item.authoringState !== 'ready') return null;
  }
  if (!/^[1-9]\d*$/.test(item.id)) return null;
  return { kind: 'editor', href: onlineEditorProjectPath(item.type === 'book' ? 'b' : 'a', item.id) } as const;
}
