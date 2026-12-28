import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  BookOpen,
  Bookmark,
  Ellipsis,
  FileText,
  Folder,
  FolderPlus,
  LibraryBig,
  LockKeyhole,
  MessagesSquare,
  PanelLeft,
  Search,
  X,
} from 'lucide-react';
import { MathInline } from '@/components/MathText';
import CollectionFolderDialog from '@/components/CollectionFolderDialog';
import { loadCollectionFolderPage } from '@/services/domains/identity';
import type { CollectionFolderPage } from '@/services/contracts';
import { requestAuthDialog } from '@/utils/authDialog';
import { contentPath } from '@/utils/routes';
import { useReadingPlaces } from './useReadingPlaces';
import { collectionPath, readingPlace, resumeBook } from './collectionState';
import { useBookmarkActions, useBookmarkOwner, useBookmarkUpdates } from './useBookmarks';
import './library.css';

const pageSize = 24;
type Options = { folder: string; kind: string; query: string; order: string; page: number };
type Props = {
  only?: 'blog' | 'book' | 'forum' | 'status' | 'question';
  profile?: boolean;
  onManage?: (folderId?: string) => void;
  onCount?: (total: number) => void;
};

const defaults: Options = { folder: '', kind: '', query: '', order: 'newest', page: 1 };
const types = ['blog', 'book', 'question', 'forum', 'status'];
const orders = ['newest', 'oldest', 'title'];
function readOptions(params: URLSearchParams, only: Props['only']): Options {
  const folder = params.get('folder') || '';
  const kind = params.get('kind') || '';
  const order = params.get('order') || '';
  const page = Number(params.get('page'));
  return {
    folder: !only && /^\d+$/.test(folder) ? folder : '',
    kind: only || (types.includes(kind) ? kind : ''),
    query: (params.get('query') || '').slice(0, 160),
    order: orders.includes(order) ? order : 'newest',
    page: Number.isSafeInteger(page) && page > 0 && page <= 1000000 ? page : 1,
  };
}

export default function CollectionLibrary(props: Props) {
  const owner = useBookmarkOwner();
  const { t } = useTranslation('common');
  if (props.only && !owner)
    return (
      <button type="button" className="library-return" onClick={requestAuthDialog}>
        {t('library.signIn')}
      </button>
    );
  return <LibraryView key={JSON.stringify([owner, props.only])} {...props} owner={owner} />;
}

function LibraryView({ only, profile = false, onManage, onCount, owner }: Props & { owner?: string }) {
  const { t } = useTranslation('common');
  const [params, setParams] = useSearchParams();
  useReadingPlaces(owner);
  const storage = owner ? 'rinspace:collection-view:' + owner + (only ? ':' + only : '') : '';
  const [local, setLocal] = useState(() => {
    try {
      return new URLSearchParams((storage && sessionStorage.getItem(storage)) || '');
    } catch {
      return new URLSearchParams();
    }
  });
  const options = readOptions(profile ? new URLSearchParams(params.get('library') || '') : local, only);
  const { folder, kind, page, order, query } = options;
  const [input, setInput] = useState(query);
  const [result, setResult] = useState<CollectionFolderPage>();
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<'missing' | 'error'>();
  const failed = !!failure;
  const [creating, setCreating] = useState(false);
  const [revision, refresh] = useState(0);
  const drawer = useRef<HTMLDialogElement>(null);
  const section = useRef<HTMLElement>(null);
  const opened = useRef(false);
  useEffect(() => {
    const element = section.current;
    if (!element || !profile || !result || opened.current) return;
    opened.current = true;
    if (element.getBoundingClientRect().top > window.innerHeight / 2) {
      element.scrollIntoView?.({ block: 'start' });
    }
  }, [profile, result]);
  const countRef = useRef(onCount);
  countRef.current = onCount;
  const actions = useBookmarkActions();
  useBookmarkUpdates(() => refresh((v) => v + 1));
  const change = (patch: Partial<Options>, replace = false) => {
    const next = { ...options, page: 1, ...patch };
    if (patch.page && patch.page !== page && (section.current?.getBoundingClientRect().top ?? 0) < 0) {
      section.current?.scrollIntoView?.({ block: 'start' });
    }
    const values = new URLSearchParams();
    for (const key of Object.keys(defaults) as (keyof Options)[]) {
      if (next[key] !== defaults[key]) values.set(key, String(next[key]));
    }
    if (profile) {
      setParams(
        (prev) => {
          const copy = new URLSearchParams(prev);
          if (values.size) copy.set('library', values.toString());
          else copy.delete('library');
          return copy;
        },
        { replace, preventScrollReset: true },
      );
    } else {
      setLocal(values);
      try {
        if (storage) sessionStorage.setItem(storage, values.toString());
      } catch {
        /* optional device state */
      }
    }
  };

  useEffect(() => setInput(query), [query]);
  useEffect(() => {
    if (query === input) return;
    const timer = window.setTimeout(() => change({ query: input }, true), 280);
    return () => window.clearTimeout(timer);
  }, [input, query, folder, kind, order, page]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setFailure(undefined);
    void loadCollectionFolderPage({
      view: 'library',
      folderId: folder,
      kind,
      query,
      order,
      page,
      pageSize,
      signal: controller.signal,
    })
      .then((data) => {
        if (controller.signal.aborted) return;
        if (!data.canManage || (owner && data.ownerUid !== owner)) {
          setResult(undefined);
          setFailure('error');
          return;
        }
        if (!data.items.length && page > 1 && data.count <= (page - 1) * pageSize) {
          change({ page: Math.max(1, Math.ceil(data.count / pageSize)) }, true);
          return;
        }
        setResult(data);
        countRef.current?.(data.totalCount ?? data.count);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const missing = folder && error instanceof Error && 'status' in error &&
          (error.status === 400 || error.status === 404) && error.message === 'folder not found';
        setFailure(missing ? 'missing' : 'error');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [owner, folder, kind, page, order, query, revision]);

  const data = result;
  const folders = data?.folders ?? [];
  const current = folders.find((f) => f.id === folder);
  const bookView = !folder && kind === 'book';
  const parent = current && folders.find((f) => f.id === current.parentId);
  const title =
    current?.name ||
    (only && !bookView ? t('library.' + only) : t(bookView ? 'library.books' : 'library.all'));
  const pages = Math.ceil((data?.count || 0) / pageSize);
  function select(folderId = '', books = false) {
    if (drawer.current?.open) drawer.current.close();
    setInput('');
    change({ ...defaults, folder: folderId, kind: only || (books ? 'book' : '') });
  }

  const nav = (
    <div className="library-tree">
      <button type="button" aria-current={!folder && !bookView} onClick={() => select()}>
        <Bookmark size={17} />
        <span>{t('library.all')}</span>
        <small>{data?.totalCount}</small>
      </button>
      <button type="button" aria-current={bookView} onClick={() => select('', true)}>
        <LibraryBig size={17} />
        <span>{t('library.books')}</span>
        <small>{data?.bookCount}</small>
      </button>
      <div className="library-head">
        <strong>{t('library.folders')}</strong>
        <button
          type="button"
          aria-label={t('library.create')}
          onClick={() => {
            if (drawer.current?.open) drawer.current.close();
            setCreating(true);
          }}
        >
          <FolderPlus size={17} />
        </button>
      </div>
      {folders.map((f) => {
        const path = collectionPath(folders, f.id);
        return (
          <button
            type="button"
            key={f.id}
            aria-current={folder === f.id}
            title={path}
            onClick={() => select(f.id)}
          >
            <Folder size={16} />
            <span>{f.parentId && f.parentId !== data?.defaultId ? path : f.name}</span>
            <small>{f.itemCount}</small>
          </button>
        );
      })}
      <a href="/bookmarks?world=inner" className="library-private">
        <LockKeyhole size={16} />
        <span>{t('library.tweet')}</span>
      </a>
      <small>{t('library.private')}</small>
    </div>
  );
  return (
    <section
      ref={section}
      className={'collection-library' + (only ? ' library-shelf' : '')}
      aria-label={t('library.all')}
    >
      {!only && <div className="library-side">{nav}</div>}
      <div className="library-body">
        <div className="library-head">
          {!only && (
            <button
              type="button"
              className="library-drawer-trigger"
              aria-label={t('library.choose')}
              onClick={() => drawer.current?.showModal()}
            >
              <PanelLeft size={17} />
            </button>
          )}
          <strong title={collectionPath(folders, folder)}>{title}</strong>
          {onManage && (
            <button type="button" onClick={() => onManage(folder || undefined)}>
              {t('library.advanced')}
            </button>
          )}
        </div>
        {parent && (
          <button type="button" className="library-parent" onClick={() => select(parent.id)}>
            <Folder size={14} />
            {collectionPath(folders, parent.id)}
          </button>
        )}
        <div className="library-filter">
          <label>
            <Search size={16} />
            <input
              type="search"
              value={input}
              maxLength={160}
              aria-label={t('library.search')}
              placeholder={t(
                folder
                  ? 'library.searchHere'
                  : bookView
                    ? 'library.searchShelf'
                    : only
                      ? 'library.searchType'
                      : 'library.search',
              )}
              onChange={(e) => setInput(e.target.value)}
            />
          </label>
          {!only && (
            <select
              aria-label={t('library.filter')}
              value={kind}
              onChange={(e) => change({ kind: e.target.value })}
            >
              <option value="">{t('library.types')}</option>
              {types.map((k) => (
                <option key={k} value={k}>
                  {t('library.' + k)}
                </option>
              ))}
            </select>
          )}
          <select
            aria-label={t('library.sort')}
            value={order}
            onChange={(e) => change({ order: e.target.value })}
          >
            {orders.map((k) => (
              <option key={k} value={k}>
                {t('library.' + k)}
              </option>
            ))}
          </select>
        </div>
        <div className="library-head">
          <small>{t('library.public')}</small>
          {!failed && <small>{loading ? t('library.loading') : t('library.count', { count: data?.count ?? 0 })}</small>}
        </div>
        {folder && input && (
          <button type="button" onClick={() => change({ folder: '', kind: '', query: input })}>
            {t('library.searchAll')}
          </button>
        )}
        <div aria-busy={loading} className="library-rows">
          {failed ? (
            <div role="alert">
              {failure === 'missing' ? t('library.missing') : (
                <>
                  {t('library.error')}{' '}
                  <button type="button" onClick={() => refresh((v) => v + 1)}>
                    {t('library.retry')}
                  </button>
                </>
              )}
              {folder && (
                <button type="button" onClick={() => select()}>
                  {t('library.all')}
                </button>
              )}
            </div>
          ) : !data ? null : !data.items.length ? (
            <div className="library-empty">
              {t(!query && bookView ? 'library.emptyShelf' : query || kind ? 'library.none' : 'library.empty')}
              {(query || (!only && kind)) && (
                <button type="button" onClick={() => select(folder)}>
                  {t('library.clear')}
                </button>
              )}
            </div>
          ) : (
            data.items.map(({ item, collectionId, folderId }) => {
              const type =
                item.type === 'discussion' || item.type === 'announcement'
                  ? 'forum'
                  : item.type === 'dynamic'
                    ? 'status'
                    : item.type;
              const isBook = type === 'book';
              const place = isBook ? readingPlace(item.id, data.ownerUid) : undefined;
              const target = contentPath(item.type, item.id, item.title);
              const resume = place ? resumeBook(item.id, item.title, data.ownerUid) : target;
              return (
                <div className="library-row" key={collectionId}>
                  <div className={'library-symbol' + (isBook ? ' library-book' : '')}>
                    {isBook ? (
                      <BookOpen size={18} />
                    ) : type === 'blog' ? (
                      <FileText size={18} />
                    ) : (
                      <MessagesSquare size={18} />
                    )}
                  </div>
                  <div className="library-entry">
                    <Link to={target}>
                      <MathInline text={item.title || item.excerpt || item.id} />
                    </Link>
                    <small>
                      {t('library.' + type)}　{item.author} · {collectionPath(folders, folderId)}
                    </small>
                    {place && (
                      <Link to={resume} className="library-progress">
                        <progress max={place.total} value={place.current} />
                        {t('library.progress', { title: place.title })}
                      </Link>
                    )}
                  </div>
                  {isBook && (
                    <Link className="library-resume" to={resume}>
                      {t(place ? 'library.continue' : 'library.open')}
                    </Link>
                  )}
                  <button
                    type="button"
                    disabled={!!actions.busyId}
                    aria-label={t('library.manage') + ' ' + item.title}
                    onClick={() => actions.manage(item)}
                  >
                    <Ellipsis size={18} />
                  </button>
                </div>
              );
            })
          )}
        </div>
        {!failed && pages > 1 && (
          <div className="library-head">
            <button type="button" disabled={page <= 1} onClick={() => change({ page: page - 1 })}>
              {t('library.prev')}
            </button>
            <small>{t('library.currentPage', { page, pages })}</small>
            <button type="button" disabled={page >= pages} onClick={() => change({ page: page + 1 })}>
              {t('library.next')}
            </button>
          </div>
        )}
      </div>
      {!only && (
        <dialog
          ref={drawer}
          onClick={(e) => {
            if (e.target === e.currentTarget) drawer.current?.close();
          }}
          className="library-dialog"
          aria-label={t('library.folders')}
        >
          <div className="library-dialog-inner">
            <div className="library-head">
              <strong>{t('library.choose')}</strong>
              <button type="button" aria-label={t('library.close')} onClick={() => drawer.current?.close()}>
                <X size={17} />
              </button>
            </div>
            {nav}
          </div>
        </dialog>
      )}
      {creating && (
        <CollectionFolderDialog
          busy={false}
          error=""
          onClose={() => setCreating(false)}
          parentId={current?.id}
          onCreate={(id) => {
            setCreating(false);
            select(id);
          }}
        />
      )}
      {actions.overlay}
    </section>
  );
}
