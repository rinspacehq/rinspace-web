import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import { getCurrentUser } from '@/services/profile';
import { loadContentDetail } from '@/services/domains/article';
import { navigateToOnlineEditorPath } from '@/utils/onlineEditor';
import TexlyreMarkdownEntry from './TexlyreMarkdownEntry';

vi.mock('@/services/profile', () => ({ getCurrentUser: vi.fn() }));
vi.mock('@/services/domains/article', () => ({ loadContentDetail: vi.fn() }));
vi.mock('@/components/SiteTopbarShell', () => ({ default: () => null }));
vi.mock('@/i18n/useFeatureTranslation', () => ({ useFeatureTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/components/LoadingState', () => ({ default: () => <div>Loading</div> }));
vi.mock('@/utils/onlineEditor', async () => {
  const actual = await vi.importActual<typeof import('@/utils/onlineEditor')>('@/utils/onlineEditor');
  return { ...actual, navigateToOnlineEditorPath: vi.fn() };
});
beforeEach(() => { vi.clearAllMocks(); vi.mocked(getCurrentUser).mockResolvedValue({ id: 'writer' } as never); });
const open = (entry: string, extra: Partial<React.ComponentProps<typeof TexlyreMarkdownEntry>> = {}) =>
  render(<MemoryRouter initialEntries={[entry]}><TexlyreMarkdownEntry fallback={<div>Original draft recovery</div>} {...extra} /></MemoryRouter>);

test('opens Markdown creation in TeXlyre with folder and unsent-draft context', async () => {
  open('/write/markdown?worksFolderId=7');
  await waitFor(() => expect(navigateToOnlineEditorPath).toHaveBeenCalledTimes(1));
  const url = new URL(vi.mocked(navigateToOnlineEditorPath).mock.calls[0][0]);
  expect(url.pathname).toBe('/editor/');
  expect(Object.fromEntries(url.searchParams)).toEqual({ create: 'article', format: 'markdown', legacyDraftRef: 'new', worksFolderId: '7' });
});

test('resolves an existing article to its canonical managed repository', async () => {
  vi.mocked(loadContentDetail).mockResolvedValue({ id: '41', type: 'blog', authorUid: 'writer' } as never);
  open('/write/markdown?edit=existing-title');
  await waitFor(() => expect(navigateToOnlineEditorPath).toHaveBeenCalledTimes(1));
  const url = new URL(vi.mocked(navigateToOnlineEditorPath).mock.calls[0][0]);
  expect(Object.fromEntries(url.searchParams)).toEqual({ mode: 'managed', owner: 'a', repository: '41' });
});

test('retains an explicit legacy recovery entry without fetching or redirecting', () => {
  open('/write/markdown?edit=existing-title&legacy=1');
  expect(screen.getByText('Original draft recovery')).toBeTruthy();
  expect(getCurrentUser).not.toHaveBeenCalled();
  expect(navigateToOnlineEditorPath).not.toHaveBeenCalled();
});

test('offers retry on failure without mounting the old writer', async () => {
  vi.mocked(loadContentDetail).mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ id: '41', type: 'blog', authorUid: 'writer' } as never);
  open('/write/markdown?edit=existing-title');
  expect((await screen.findByRole('alert')).textContent).toBe('editorEntry.failed');
  expect(screen.queryByText('Original draft recovery')).toBeNull();
  expect(navigateToOnlineEditorPath).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('editorEntry.retry'));
  await waitFor(() => expect(navigateToOnlineEditorPath).toHaveBeenCalledTimes(1));
});

test('does not open a legacy form when anonymous', async () => {
  vi.mocked(getCurrentUser).mockResolvedValueOnce(null);
  open('/write?edit=41');
  expect(await screen.findByText('editorEntry.login')).toBeTruthy();
  expect(screen.queryByText('Original draft recovery')).toBeNull();
  expect(loadContentDetail).not.toHaveBeenCalled();
});

test('restores the intended Markdown chapter with its recovery reference', async () => {
  vi.mocked(loadContentDetail).mockResolvedValue({ id: '7', type: 'book', book: { kind: 'markdown' }, authorUid: 'writer' } as never);
  open('/books/7/workspace', { kind: 'book', contentRef: '7', filePath: 'chapters/topic.md' });
  await waitFor(() => expect(navigateToOnlineEditorPath).toHaveBeenCalledTimes(1));
  const params = new URL(vi.mocked(navigateToOnlineEditorPath).mock.calls[0][0]).searchParams;
  expect(Object.fromEntries(params)).toEqual({ mode: 'managed', owner: 'b', repository: '7', file: '/chapters/topic.md', legacySection: 'chapters/topic.md' });
});

test.each([
  { type: 'blog', authorUid: 'writer' },
  { type: 'book', authorUid: 'other' },
  { type: 'book', authorUid: 'writer', authoringState: 'failed' },
])('rejects mismatched projects or another author', async fields => {
  vi.mocked(loadContentDetail).mockResolvedValue({ ...fields, id: '41', book: { kind: 'markdown' } } as never);
  open('/books/41/edit', { kind: 'book', contentRef: '41' });
  expect(await screen.findByText('editorEntry.unavailable')).toBeTruthy();
  expect(navigateToOnlineEditorPath).not.toHaveBeenCalled();
});
