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

type SavedState = Pick<BookmarkChange, 'active' | 'count'>;

// Keep one owner-scoped answer for the icon, the action and the counter.
// The feed is cacheable and may have been loaded before a removal or a login.
export function useSavedPosts(items: Pick<BookmarkTarget, 'id'>[], account: string | undefined) {
  const ids = Array.from(new Set(items.map((item) => item.id).filter((id) => /^\d+$/.test(id))))
    .sort()
    .join(',');
  const [snapshot, setSnapshot] = useState<{ owner: string; byId: Map<string, SavedState> }>();
  const [revision, refresh] = useState(0);
  const request = useRef<AbortController | undefined>(undefined);
  useBookmarkUpdates((change) => {
    if (!account || account !== getStoredSession()?.sub) return;
    request.current?.abort();
    if (change) {
      setSnapshot((prev) => {
        const byId = new Map(prev?.owner === account ? prev.byId : undefined);
        byId.set(change.id, { active: change.active, count: change.count ?? byId.get(change.id)?.count });
        return { owner: account, byId };
      });
    }
    refresh((v) => v + 1);
  });
  useEffect(() => {
    if (!account || !ids) {
      setSnapshot(undefined);
      return;
    }
    const ctrl = new AbortController();
    request.current = ctrl;
    async function load(owner: string) {
      const byId = new Map<string, SavedState>();
      const list = ids.split(',');
      for (let n = 0; n < list.length; n += 100) {
        const batch = list.slice(n, n + 100);
        const page = await loadCollectionFolderPage({
          view: 'locations',
          ids: batch,
          signal: ctrl.signal,
        });
        if (ctrl.signal.aborted || getStoredSession()?.sub !== owner) return;
        if (!page.canManage || page.ownerUid !== owner) return;
        if (page.states) {
          for (const state of page.states) {
            if (batch.includes(state.postId)) byId.set(state.postId, state);
          }
        } else {
          // Compatible with the original locations response during a rolling upgrade.
          for (const entry of page.locations ?? []) {
            if (batch.includes(entry.postId)) byId.set(entry.postId, { active: true });
          }
        }
      }
      setSnapshot({ owner, byId });
    }
    // A transient failure must not clear this owner's last confirmed state.
    void load(account).catch(() => undefined);
    return () => ctrl.abort();
  }, [ids, account, revision]);
  const states = snapshot?.owner === account ? snapshot?.byId : undefined;
  return {
    has: (id: string) => states?.get(id)?.active === true,
    count: (id: string) => states?.get(id)?.count,
  };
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
      if (!scope || pending.current || getStoredSession()?.sub !== scope) return;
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
    if (!scope || pending.current || getStoredSession()?.sub !== scope) return;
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
          notifyBookmarks();
          setNotice({
            text: t('library.moved', { name }),
            undo: () =>
              run(editing, async () => {
                await moveCollectionItem({ collectionId, folderId: from });
                if (getStoredSession()?.sub !== scope) return;
                notifyBookmarks();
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
  return { toggle, manage, overlay, busyId, editing, owner: scope };
}
