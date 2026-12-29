import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { switchCollection } from '@/services/domains/discussion';
import {
  createCollectionFolder,
  loadCollectionFolderPage,
  moveCollectionItem,
} from '@/services/domains/identity';
import type { CollectionFolderPage, FeedItem } from '@/services/contracts';
import CollectionLibrary from './CollectionLibrary';
import { bookmarkChannel, notifyBookmarks, readingPlace, rememberReadingPlace, resumeBook } from './collectionState';
import { useBookmarkActions, useSavedPosts } from './useBookmarks';

vi.mock('@/services/domains/identity', () => ({
  createCollectionFolder: vi.fn(),
  loadCollectionFolderPage: vi.fn(),
  moveCollectionItem: vi.fn(),
}));
vi.mock('@/services/domains/discussion', () => ({ switchCollection: vi.fn() }));

const book: FeedItem = {
  type: 'book',
  id: '102',
  author: 'Alice',
  title: 'Topology',
  tags: ['geometry'],
  meta: '',
  interactions: '',
  heat: '',
  excerpt: '',
};
const root = {
  id: '1',
  name: '默认收藏',
  childCount: 1,
  itemCount: 0,
  isDefault: true,
  position: 0,
  createdAt: '',
  updatedAt: '',
};
const folder = { ...root, id: '2', parentId: '1', name: '几何', itemCount: 1, isDefault: false };
const result: CollectionFolderPage = {
  ownerUserId: 'reader',
  ownerUid: '42',
  canManage: true,
  defaultId: '1',
  currentId: '1',
  folders: [root, folder],
  tree: [],
  breadcrumbs: [],
  children: [],
  locations: [{ postId: '102', folderId: '2', collectionId: '15' }],
  items: [{ item: book, collectionId: '15', folderId: '2', updatedAt: '', collectedAt: '' }],
  totalCount: 1,
  bookCount: 1,
  count: 1,
};

function Control() {
  const a = useBookmarkActions();
  const ids = useSavedPosts([book], '42');
  return (
    <>
      <button onClick={() => a.toggle(book, ids.has(book.id))}>{ids.has(book.id) ? 'edit' : 'save'}</button>
      {a.overlay}
    </>
  );
}

function At() {
  return <output data-testid="url">{useLocation().search}</output>;
}

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.setItem('rinspace-auth-hint', JSON.stringify({ sub: '42', sessionEpoch: 1 }));
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  vi.mocked(loadCollectionFolderPage).mockResolvedValue(result);
  vi.mocked(switchCollection).mockImplementation(async (input) => ({
    targetType: 'post',
    targetId: '102',
    bookmarked: !!input.bookmark,
    collectionCount: input.bookmark ? 1 : 0,
    folderId: input.folderId,
  }));
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
});

describe('viewer bookmark state', () => {
  const saved = { ...result, states: [{ postId: book.id, active: true, count: 2 }] };
  const removed = { ...result, states: [{ postId: book.id, active: false, count: 1 }] };

  it('uses membership and count independently, even with a stale location and feed flag', async () => {
    vi.mocked(loadCollectionFolderPage).mockResolvedValue(removed);
    const stale = { ...book, collectionActive: true, favoriteCount: 2 };
    const { result: state } = renderHook(() => useSavedPosts([stale], '42'));
    await waitFor(() => expect(state.current.count(book.id)).toBe(1));
    expect(state.current.has(book.id)).toBe(false);
    vi.mocked(loadCollectionFolderPage).mockResolvedValue({ ...saved, locations: [] });
    act(() => window.dispatchEvent(new StorageEvent('storage', { key: 'rin:collection-changed' })));
    await waitFor(() => expect(state.current.has(book.id)).toBe(true));
    expect(state.current.count(book.id)).toBe(2);
    vi.mocked(loadCollectionFolderPage).mockResolvedValue(removed);
    act(() => notifyBookmarks());
    await waitFor(() => expect(state.current.has(book.id)).toBe(false));
  });

  it('rejects an older response after a removal, keeping the confirmed count when refresh fails', async () => {
    let resolve!: (page: CollectionFolderPage) => void;
    vi.mocked(loadCollectionFolderPage)
      .mockReturnValueOnce(new Promise((done) => { resolve = done; }))
      .mockRejectedValue(new Error('offline'));
    const { result: state } = renderHook(() => useSavedPosts([book], '42'));
    act(() => notifyBookmarks({ id: book.id, active: false, count: 0 }));
    await act(async () => resolve(saved));
    expect(state.current.has(book.id)).toBe(false);
    expect(state.current.count(book.id)).toBe(0);
  });

  it('drops the previous account immediately and rejects responses for another owner', async () => {
    vi.mocked(loadCollectionFolderPage).mockResolvedValue(saved);
    const { result: state, rerender } = renderHook(
      ({ owner }: { owner?: string }) => useSavedPosts([book], owner),
      { initialProps: { owner: '42' } as { owner?: string } },
    );
    await waitFor(() => expect(state.current.has(book.id)).toBe(true));
    localStorage.setItem('rinspace-auth-hint', JSON.stringify({ sub: '43' }));
    await act(async () => rerender({ owner: '43' }));
    expect(state.current.has(book.id)).toBe(false);
    expect(state.current.count(book.id)).toBeUndefined();
    localStorage.clear();
    rerender({});
    act(() => notifyBookmarks({ id: book.id, active: true }));
    expect(state.current.has(book.id)).toBe(false);
    expect(loadCollectionFolderPage).toHaveBeenCalledTimes(2);
  });

  it('batches unique card IDs and ignores other IDs in a response', async () => {
    const items = Array.from({ length: 101 }, (_, n) => ({ id: String(n + 1) }));
    vi.mocked(loadCollectionFolderPage).mockResolvedValue(saved);
    const { result: state } = renderHook(() => useSavedPosts([...items, ...items], '42'));
    await waitFor(() => expect(loadCollectionFolderPage).toHaveBeenCalledTimes(2));
    expect(vi.mocked(loadCollectionFolderPage).mock.calls.map(([q]) => q?.ids?.length)).toEqual([100, 1]);
    expect(state.current.has(book.id)).toBe(false);
  });
});

describe('collection library', () => {
  it('saves with one click, shows immediate feedback and undoes without a picker', async () => {
    vi.mocked(loadCollectionFolderPage).mockResolvedValueOnce({ ...result, locations: [] });
    render(<Control />);
    fireEvent.click(screen.getByText('save'));
    expect(await screen.findByText('已加入默认收藏')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(switchCollection).toHaveBeenCalledWith(
      expect.objectContaining({ targetId: '102', targetType: 'post', bookmark: true }),
    );
    vi.mocked(loadCollectionFolderPage).mockResolvedValue({ ...result, locations: [] });
    fireEvent.click(screen.getByText('撤销'));
    await screen.findByText('已撤销');
    expect(switchCollection).toHaveBeenLastCalledWith(
      expect.objectContaining({ isCancel: true, bookmark: false }),
    );
    expect(screen.getByText('save')).toBeTruthy();
  });

  it('can remove a confirmed watch even if its folder record is missing', async () => {
    vi.mocked(loadCollectionFolderPage).mockResolvedValue({
      ...result, locations: [], states: [{ postId: book.id, active: true, count: 1 }],
    });
    render(<Control />);
    fireEvent.click(await screen.findByText('edit'));
    fireEvent.click(await screen.findByText('取消收藏'));
    expect(switchCollection).toHaveBeenCalledWith(
      expect.objectContaining({ targetId: book.id, bookmark: false, isCancel: true }),
    );
  });

  it('does not expose a folder picker from another account', async () => {
    vi.mocked(loadCollectionFolderPage).mockResolvedValueOnce(result)
      .mockResolvedValue({ ...result, ownerUid: 'another-reader' });
    render(<Control />);
    fireEvent.click(await screen.findByText('edit'));
    await screen.findByText('重试');
    expect(screen.queryByText('默认收藏 / 几何')).toBeNull();
    expect(screen.queryByText('取消收藏')).toBeNull();
  });

  it('opens a saved item without removing it, moves and undoes with no social toggle', async () => {
    render(<Control />);
    fireEvent.click(await screen.findByText('edit'));
    await screen.findByText('默认收藏 / 几何');
    expect(switchCollection).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('默认收藏'));
    await screen.findByText('已移到「默认收藏」');
    expect(moveCollectionItem).toHaveBeenCalledWith({ collectionId: '15', folderId: '1' });
    fireEvent.click(screen.getByText('撤销'));
    await screen.findByText('已撤销');
    expect(moveCollectionItem).toHaveBeenLastCalledWith({ collectionId: '15', folderId: '2' });
    expect(switchCollection).not.toHaveBeenCalled();
  });

  it('restores a removed item to its original folder and handles a stale quick save', async () => {
    render(<Control />);
    fireEvent.click(await screen.findByText('edit'));
    fireEvent.click(await screen.findByText('取消收藏'));
    fireEvent.click(await screen.findByText('撤销'));
    await screen.findByText('已撤销');
    expect(switchCollection).toHaveBeenLastCalledWith(
      expect.objectContaining({ bookmark: true, folderId: '2' }),
    );
    cleanup();
    vi.mocked(loadCollectionFolderPage).mockResolvedValue({ ...result, locations: [] });
    vi.mocked(switchCollection).mockResolvedValueOnce({
      targetType: 'post',
      targetId: '102',
      bookmarked: true,
      alreadySaved: true,
      collectionCount: 1,
    });
    render(<Control />);
    fireEvent.click(screen.getByText('save'));
    await screen.findByText('已收藏');
    expect(screen.queryByText('撤销')).toBeNull();
  });

  it('creates a folder and moves the same record into it, with retry on failure', async () => {
    vi.mocked(createCollectionFolder).mockResolvedValue({ ...folder, id: '3', name: 'Analysis' });
    vi.mocked(moveCollectionItem).mockRejectedValueOnce(new Error('offline'));
    render(<Control />);
    fireEvent.click(await screen.findByText('edit'));
    fireEvent.change(await screen.findByLabelText('文件夹名称'), { target: { value: 'Analysis' } });
    fireEvent.click(screen.getByText('新建并移入'));
    await screen.findByRole('alert');
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.click(screen.getByText('默认收藏 / Analysis'));
    await screen.findByText('已移到「Analysis」');
    expect(createCollectionFolder).toHaveBeenCalledTimes(1);
    expect(moveCollectionItem).toHaveBeenLastCalledWith({ collectionId: '15', folderId: '3' });
  });

  it('preserves a folder on reload, searches across folders, and keeps private bookmarks separate', async () => {
    const show = (url: string) =>
      render(
        <MemoryRouter initialEntries={[url]}>
          <CollectionLibrary profile />
          <At />
        </MemoryRouter>,
      );
    show('/@reader?tab=collection');
    await screen.findByText('Topology');
    expect(screen.getByRole('link', { name: '推文书签' }).getAttribute('href')).toBe(
      '/bookmarks?world=inner',
    );
    fireEvent.click(within(screen.getByRole('region')).getByRole('button', { name: /几何/ }));
    const url = '/@reader' + screen.getByTestId('url').textContent;
    expect(url).toContain('tab=collection');
    cleanup();
    show(url);
    const search = await screen.findByPlaceholderText('搜索当前收藏夹');
    fireEvent.change(search, { target: { value: 'geometry' } });
    await waitFor(() =>
      expect(loadCollectionFolderPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ folderId: '2', query: 'geometry' }),
      ),
    );
    fireEvent.click(screen.getByText('在全部收藏中搜索'));
    await waitFor(() =>
      expect(loadCollectionFolderPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ folderId: '', query: 'geometry' }),
      ),
    );
    fireEvent.change(screen.getByLabelText('筛选类型'), { target: { value: 'book' } });
    fireEvent.change(screen.getByLabelText('排序'), { target: { value: 'title' } });
    await screen.findByText('Topology');
    expect(loadCollectionFolderPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ view: 'library', kind: 'book', order: 'title', page: 1 }),
    );
  });

  it('sends a books-only query before pagination and resumes at the private chapter anchor', async () => {
    rememberReadingPlace('42', '102', { anchor: 'part 2', title: 'Basic', current: 2, total: 5 });
    expect(readingPlace('102', 'else')).toBeUndefined();
    expect(resumeBook('102', 'Topology', 'else')).not.toContain('#');
    render(
      <MemoryRouter>
        <CollectionLibrary only="book" />
      </MemoryRouter>,
    );
    const link = await screen.findByText('继续读');
    expect(link.getAttribute('href')).toBe('/books/102/read/topology#part%202');
    expect(screen.getByText('读至 Basic')).toBeTruthy();
    expect(loadCollectionFolderPage).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'book', pageSize: 24, page: 1 }),
    );
    expect(screen.queryByText('推文书签')).toBeNull();
  });

  it.each(['blog', 'forum', 'status', 'question'] as const)(
    'filters the %s directory on the server',
    async (kind) => {
      vi.mocked(loadCollectionFolderPage).mockResolvedValue({ ...result, items: [], count: 0 });
      render(
        <MemoryRouter>
          <CollectionLibrary only={kind} />
        </MemoryRouter>,
      );
      await screen.findByText('没有匹配的收藏');
      expect(loadCollectionFolderPage).toHaveBeenCalledWith(
        expect.objectContaining({ view: 'library', kind, page: 1 }),
      );
      expect(screen.queryByLabelText('筛选类型')).toBeNull();
    },
  );

  it('revalidates the same filtered folder when another tab saves a work', async () => {
    const url = '/@reader?tab=collection&library=' + encodeURIComponent('folder=2&order=title&query=Topology');
    render(<MemoryRouter initialEntries={[url]}><CollectionLibrary profile /></MemoryRouter>);
    await screen.findByText('Topology');
    vi.mocked(loadCollectionFolderPage).mockResolvedValue({ ...result, items: [], count: 0 });
    fireEvent(window, new StorageEvent('storage', { key: 'rin:collection-changed', newValue: '1' }));
    await screen.findByText('没有匹配的收藏');
    expect(loadCollectionFolderPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ folderId: '2', order: 'title', query: 'Topology' }),
    );
  });

  it('broadcasts an invalidation without sending private content or writing to a full store', () => {
    const channel = bookmarkChannel();
    if (!channel) throw new Error('BroadcastChannel required for this test');
    const send = vi.spyOn(channel, 'postMessage').mockImplementation(() => {});
    const store = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    try {
      notifyBookmarks({ id: '102', active: true });
      expect(send).toHaveBeenCalledWith(null);
      expect(store).not.toHaveBeenCalled();
    } finally {
      store.mockRestore();
      send.mockRestore();
    }
  });

  it('offers navigation instead of retry for a missing folder', async () => {
    vi.mocked(loadCollectionFolderPage).mockRejectedValueOnce(Object.assign(new Error('folder not found'), { status: 400 }));
    render(
      <MemoryRouter initialEntries={['/@reader?tab=collection&library=folder%3D2']}>
        <CollectionLibrary profile />
      </MemoryRouter>,
    );
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('这个收藏夹已删除或不存在');
    expect(within(alert).queryByText('重试')).toBeNull();
    fireEvent.click(within(alert).getByText('全部收藏'));
    expect(await screen.findByText('Topology')).toBeTruthy();
  });

  it('does not request the private shelf as a guest', () => {
    localStorage.clear();
    render(
      <MemoryRouter>
        <CollectionLibrary only="book" />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: '登录后查看收藏' })).toBeTruthy();
    expect(loadCollectionFolderPage).not.toHaveBeenCalled();
  });

  it('does not display another account’s library and unsubscribes after unmount', async () => {
    vi.mocked(loadCollectionFolderPage).mockResolvedValue({ ...result, ownerUid: 'someone-else' });
    const view = render(
      <MemoryRouter>
        <CollectionLibrary profile />
      </MemoryRouter>,
    );
    await screen.findByRole('alert');
    expect(screen.queryByText('Topology')).toBeNull();
    view.unmount();
    notifyBookmarks({ id: '102', active: false });
    expect(loadCollectionFolderPage).toHaveBeenCalledTimes(1);
  });
});
