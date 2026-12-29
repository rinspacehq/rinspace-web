import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Folder, Trash2, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { createCollectionFolder, loadCollectionFolderPage } from '@/services/domains/identity';
import type { CollectionFolderPage } from '@/services/contracts';
import { useAccountKey } from '@/features/identity/useAccountKey';
import { collectionPath, notifyBookmarks } from '@/features/collections/collectionState';
import '@/features/collections/library.css';

type Props = {
  postId?: string;
  busy: boolean;
  error: string;
  onClose: () => void;
  onMove?: (entryId: string, from: string, to: string, name: string) => void;
  onRemove?: (folderId: string) => void;
  onCreate?: (id: string) => void;
  parentId?: string;
};

export default function CollectionFolderDialog({
  postId,
  busy,
  error,
  onClose,
  onMove,
  onRemove,
  onCreate,
  parentId,
}: Props) {
  const { t } = useTranslation('common');
  const owner = useAccountKey();
  const dialog = useRef<HTMLDialogElement>(null);
  const [page, setPage] = useState<CollectionFolderPage>();
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const [query, setQuery] = useState('');
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [createFailed, setCreateFailed] = useState(false);
  const locked = busy || creating;
  const location = page?.locations?.find((entry) => entry.postId === postId);
  const active = page?.states?.find((entry) => entry.postId === postId)?.active;
  const remove = (folderId: string) => (
    <button
      type="button"
      className="library-remove"
      disabled={locked}
      onClick={() => onRemove?.(folderId)}
    >
      <Trash2 size={16} />
      {t('library.remove')}
    </button>
  );

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setPage(undefined);
    setFailed(false);
    void loadCollectionFolderPage({ view: 'picker', ids: postId ? [postId] : [], signal: controller.signal })
      .then((value) => {
        if (controller.signal.aborted) return;
        if (!owner || !value.canManage || value.ownerUid !== owner) {
          setFailed(true);
          return;
        }
        if (postId && !value.locations?.some((entry) => entry.postId === postId)) {
          // The work may have been removed in another tab while opening the dialog.
          notifyBookmarks();
        }
        setPage(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [postId, version, owner]);

  const folders = page?.folders || [];
  const targets = folders
    .map((folder) => ({ ...folder, path: collectionPath(folders, folder.id) }))
    .filter((folder) => folder.path.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const create = async () => {
    if (locked || !page || !name.trim()) return;
    setCreating(true);
    setCreateFailed(false);
    try {
      const folder = await createCollectionFolder({
        name: name.trim(),
        parentId: parentId || page.defaultId,
      });
      setPage({ ...page, folders: [...page.folders, folder] });
      setQuery('');
      setName('');
      if (!location) notifyBookmarks();
      if (location) onMove?.(location.collectionId, location.folderId, folder.id, folder.name);
      else onCreate?.(folder.id);
    } catch {
      setCreateFailed(true);
    } finally {
      setCreating(false);
    }
  };

  return createPortal(
    <dialog
      className="library-dialog"
      ref={dialog}
      aria-label={t(postId ? 'library.manage' : 'library.create')}
      onCancel={(event) => {
        event.preventDefault();
        if (!locked) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !locked) onClose();
      }}
    >
      <div className="library-dialog-inner">
        <div className="library-head">
          <strong>{t(postId ? 'library.manage' : 'library.create')}</strong>
          <button type="button" aria-label={t('library.close')} disabled={locked} onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        {failed ? (
          <button type="button" onClick={() => setVersion(version + 1)}>
            {t('library.retry')}
          </button>
        ) : !page ? (
          <p role="status">{t('library.loading')}</p>
        ) : postId && !location ? (
          active ? remove(page.defaultId) : <p role="alert">{t('library.locationError')}</p>
        ) : (
          <>
            {location && (
              <>
                {folders.length > 7 && (
                  <input
                    type="search"
                    placeholder={t('library.findFolder')}
                    aria-label={t('library.findFolder')}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                )}
                <div className="library-locations">
                  {!targets.length && <small>{t('collection.noMatches')}</small>}
                  {targets.map((folder) => (
                    <button
                      key={folder.id}
                      type="button"
                      disabled={locked || location.folderId === folder.id}
                      aria-current={location.folderId === folder.id ? 'location' : undefined}
                      onClick={() =>
                        onMove?.(location.collectionId, location.folderId, folder.id, folder.name)
                      }
                    >
                      <Folder size={17} />
                      <span>{folder.path}</span>
                      {location.folderId === folder.id && (
                        <Check size={17} aria-label={t('library.current')} />
                      )}
                    </button>
                  ))}
                </div>
              </>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void create();
              }}
            >
              <input
                required
                maxLength={40}
                disabled={locked}
                aria-label={t('library.name')}
                value={name}
                placeholder={t('library.name')}
                onChange={(e) => setName(e.target.value)}
              />
              <button disabled={locked || !name.trim()} type="submit">
                {t(location ? 'library.newMove' : 'library.createOnly')}
              </button>
            </form>
            {location && remove(location.folderId)}
          </>
        )}
        {(createFailed || error) && <p role="alert">{error || t('library.error')}</p>}
      </div>
    </dialog>,
    document.body,
  );
}
