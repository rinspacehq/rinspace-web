import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import { getCurrentUser } from '@/services/profile';
import { loadContentDetail } from '@/services/domains/article';
import { navigateToOnlineEditorPath } from '@/utils/onlineEditor';
import TexlyreMarkdownEntry from './TexlyreMarkdownEntry';

vi.mock('@/services/profile', () => ({ getCurrentUser: vi.fn() }));
vi.mock('@/services/domains/article', () => ({ loadContentDetail: vi.fn() }));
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
  vi.mocked(loadContentDetail).mockResolvedValue({ id: '41' } as never);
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

test('keeps the existing writing page available if account or source resolution fails', async () => {
  vi.mocked(loadContentDetail).mockRejectedValue(new Error('offline'));
  open('/write/markdown?edit=existing-title');
  expect(await screen.findByText('Original draft recovery')).toBeTruthy();
  expect(navigateToOnlineEditorPath).not.toHaveBeenCalled();
});
