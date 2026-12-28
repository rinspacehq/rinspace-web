import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import CollectionFolderDialog from '@/components/CollectionFolderDialog';
import { loadCollectionFolderPage, moveCollectionItem } from '@/services/domains/identity';
import { switchCollection } from '@/services/domains/discussion';
import { getStoredSession } from '@/services/phoneAuth';
import {
  bookmarkChannel,
  bookmarkRequest,
  bookmarksChanged,
  notifyBookmarks,
  type BookmarkChange,
  type BookmarkTarget,
} from './collectionState';

import { useAccountKey as useBookmarkOwner } from '@/features/identity/useAccountKey';
export { useBookmarkOwner };

export function useBookmarkUpdates(fn: (change?: BookmarkChange) => void) {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    const receive = (event: Event) => latest.current((event as CustomEvent<BookmarkChange>).detail);
    const channel = bookmarkChannel();
    const refresh = () => latest.current();
    channel?.addEventListener('message', refresh);
    const invalidate = (event: StorageEvent) => {
      if (event.key === bookmarksChanged) latest.current();
    };
    window.addEventListener(bookmarksChanged, receive);
    window.addEventListener('storage', invalidate);
    return () => {
      channel?.removeEventListener('message', refresh);
      window.removeEventListener(bookmarksChanged, receive);
      window.removeEventListener('storage', invalidate);
    };
  }, []);
}

// Resolve the visible records, including those older than the first collection page.
export function useSavedPosts(items: BookmarkTarget[], account: string | undefined) {
  const ids = Array.from(new Set(items.map((item) => item.id).filter((id) => /^\d+$/.test(id))))
    .sort()
    .join(',');
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [revision, refresh] = useState(0);
  useBookmarkUpdates((change) => {
    if (!change) {
      refresh((v) => v + 1);
      return;
    }
    setSaved((prev) => {
      const next = new Set(prev);
      if (change.active) next.add(change.id);
      else next.delete(change.id);
      return next;
    });
    refresh((v) => v + 1);
  });
  useEffect(() => {
    setSaved(new Set());
  }, [account]);
  useEffect(() => {
    if (!account || !ids) return;
    const ctrl = new AbortController();
    async function load() {
      const savedIds = new Set<string>();
      const list = ids.split(',');
      for (let n = 0; n < list.length; n += 100) {
        const page = await loadCollectionFolderPage({
          view: 'locations',
          ids: list.slice(n, n + 100),
          signal: ctrl.signal,
        });
        if (ctrl.signal.aborted) return;
        page.locations?.forEach((entry) => savedIds.add(entry.postId));
      }
      setSaved(savedIds);
    }
    // A transient failure must not clear already known bookmarks.
    void load().catch(() => undefined);
    return () => ctrl.abort();
  }, [ids, account, revision]);
  return saved;
}

type Notice = { text: string; item?: BookmarkTarget; undo?: () => Promise<void> };

export function useBookmarkActions() {
  const { t } = useTranslation('common');
  const [editing, setEditing] = useState<BookmarkTarget>();
  const [notice, setNotice] = useState<Notice>();
  const [failure, setFailure] = useState('');
  const [busyId, setBusyId] = useState('');
  const pending = useRef(false);
  const scope = useBookmarkOwner();
  useEffect(() => {
    setNotice(undefined);
    setEditing(undefined);
    setFailure('');
  }, [scope]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(undefined), 7000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const run = useCallback(
    async (item: BookmarkTarget, work: () => Promise<void>) => {
      if (pending.current || getStoredSession()?.sub !== scope) return;
      pending.current = true;
      setBusyId(item.id);
      setFailure('');
      setNotice(undefined);
      try {
        await work();
        setEditing(undefined);
      } catch {
        setFailure(t('library.error'));
      } finally {
        pending.current = false;
        setBusyId('');
      }
    },
    [t, scope],
  );

  async function save(item: BookmarkTarget, active: boolean, folderId?: string, undo = false) {
    const result = await switchCollection(bookmarkRequest(item, active, active ? folderId : undefined));
    if (getStoredSession()?.sub !== scope) return;
    if (result.bookmarked !== active) throw new Error('Unexpected bookmark state');
    notifyBookmarks({ id: item.id, active, count: result.collectionCount });
    if (result.alreadySaved) {
      setNotice({ text: t('library.active'), item });
      return;
    }
    setNotice(
      undo
        ? { text: t('library.restored') }
        : {
            text: t(active ? 'library.added' : 'library.removed'),
            item: active ? item : undefined,
            undo: () => run(item, () => save(item, !active, result.folderId || folderId, true)),
          },
    );
  }

  const manage = (item: BookmarkTarget) => {
    if (pending.current || getStoredSession()?.sub !== scope) return;
    setNotice(undefined);
    setFailure('');
    setEditing(item);
  };

  function toggle(item: BookmarkTarget, active: boolean) {
    if (active) manage(item);
    else void run(item, () => save(item, true));
  }

  const overlay = editing ? (
    <CollectionFolderDialog
      key={editing.id}
      postId={editing.id}
      busy={!!busyId}
      error={failure}
      onClose={() => {
        setEditing(undefined);
        setFailure('');
      }}
      onMove={(collectionId, from, folderId, name) =>
        void run(editing, async () => {
          await moveCollectionItem({ collectionId, folderId });
          if (getStoredSession()?.sub !== scope) return;
          notifyBookmarks({ id: editing.id, active: true });
          setNotice({
            text: t('library.moved', { name }),
            undo: () =>
              run(editing, async () => {
                await moveCollectionItem({ collectionId, folderId: from });
                if (getStoredSession()?.sub !== scope) return;
                notifyBookmarks({ id: editing.id, active: true });
                setNotice({ text: t('library.restored') });
              }),
          });
        })
      }
      onRemove={(folderId) => void run(editing, () => save(editing, false, folderId))}
    />
  ) : notice || failure ? (
    createPortal(
      <div className="library-feedback" role={failure ? 'alert' : 'status'}>
        <span>{failure || notice?.text}</span>
        {notice?.item && (
          <button type="button" onClick={() => notice.item && manage(notice.item)}>
            {t('library.move')}
          </button>
        )}
        {notice?.undo && (
          <button type="button" onClick={notice.undo}>
            {t('library.undo')}
          </button>
        )}
        {failure && (
          <button type="button" onClick={() => setFailure('')}>
            {t('library.close')}
          </button>
        )}
      </div>,
      document.body,
    )
  ) : null;
  return { toggle, manage, overlay, busyId, editing };
}
