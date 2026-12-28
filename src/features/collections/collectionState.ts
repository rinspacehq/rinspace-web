import type { CollectionTargetInput, FeedItem } from '@/services/contracts';
import { getStoredSession } from '@/services/phoneAuth';
import { bookReadingPath } from '@/utils/routes';

export type BookmarkTarget = Pick<FeedItem, 'id' | 'type' | 'title'>;
export type BookmarkChange = { id: string; active: boolean; count?: number };
export const bookmarksChanged = 'rin:collection-changed';

export function notifyBookmarks(change?: BookmarkChange) {
  window.dispatchEvent(new CustomEvent(bookmarksChanged, { detail: change }));
}

export function bookmarkRequest(
  item: BookmarkTarget,
  active: boolean,
  folderId?: string,
): CollectionTargetInput {
  const kind = item.type;
  const targetType =
    kind === 'book' || kind === 'task' || kind === 'tag'
      ? 'post'
      : kind === 'announcement' || kind === 'forum'
        ? 'discussion'
        : kind === 'status'
          ? 'dynamic'
          : kind;
  return {
    targetType,
    ...(/^\d+$/.test(item.id) ? { targetId: item.id } : { slug: item.id }),
    bookmark: active,
    isCancel: !active,
    folderId,
  };
}

export function collectionPath(folders: { id: string; parentId?: string; name: string }[], id: string) {
  const seen = new Set<string>();
  const names: string[] = [];
  let folder = folders.find((f) => f.id === id);
  while (folder && !seen.has(folder.id)) {
    names.unshift(folder.name);
    seen.add(folder.id);
    const parent = folder.parentId;
    folder = folders.find((f) => f.id === parent);
  }
  return names.join(' / ');
}

type ReadingPlace = { anchor: string; title: string; current: number; total: number };
function key(owner: string, id: string) {
  return 'rinspace:book-position:v1:' + owner + ':' + id;
}

export function rememberReadingPlace(owner: string, id: string, place: ReadingPlace) {
  if (!owner || !id || !place.anchor || !place.title || place.current < 1 || place.current > place.total)
    return;
  try {
    localStorage.setItem(key(owner, id), JSON.stringify(place));
  } catch {
    // Reading should also work in a browser with device storage disabled.
  }
}

export function readingPlace(id: string, owner = getStoredSession()?.sub): ReadingPlace | undefined {
  if (!owner) return;
  try {
    const place = JSON.parse(localStorage.getItem(key(owner, id)) || 'null');
    if (
      typeof place?.anchor === 'string' &&
      typeof place.title === 'string' &&
      Number.isInteger(place.current) &&
      Number.isInteger(place.total) &&
      place.current >= 1 &&
      place.total >= place.current
    )
      return place;
  } catch {
    return;
  }
}

export function resumeBook(id: string, title: string, owner?: string) {
  const place = readingPlace(id, owner);
  return bookReadingPath(id, title) + (place ? '#' + encodeURIComponent(place.anchor) : '');
}
