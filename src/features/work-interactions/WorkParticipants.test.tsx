import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ensureLocaleNamespaces, i18n } from '@/i18n';
import CardActionButton from '@/components/CardActionButton';
import WorkParticipants from './WorkParticipants';

vi.mock('@/app/providers/ThemeProvider', () => ({ useTheme: () => ({ resolved: 'light' }) }));
const reader = { name: 'Mira', handle: 'mira', avatar: '' };
const page = (items: unknown[], hasMore = false) => new Response(JSON.stringify({ items, hasMore }));
beforeEach(async () => {
  await ensureLocaleNamespaces('en', ['wallet']);
  await i18n.changeLanguage('en');
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('loads grouped gifts only on intent, links to the sender and preserves the primary action', async () => {
  const fetcher = vi.fn().mockResolvedValue(page([{ ...reader, gifts: [{ gift: 'lantern', count: 2 }, { gift: 'cloud', count: 1 }] }]));
  vi.stubGlobal('fetch', fetcher);
  const click = vi.fn();
  render(<MemoryRouter><WorkParticipants kind="tip" postID="73"><button onClick={click}>Tip</button></WorkParticipants></MemoryRouter>);
  const trigger = screen.getByRole('button', { name: 'Tip' });
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.focus(trigger);
  expect(await screen.findByText('Wish Lantern')).toBeTruthy();
  expect(screen.getByText('×2')).toBeTruthy();
  expect(screen.getByText('×1')).toBeTruthy();
  expect(screen.getByText('Mira').closest('a')?.pathname).toBe('/@mira');
  expect(fetcher.mock.calls[0][0]).toContain('/api/content/73/participants?kind=tip&offset=0');
  fireEvent.click(trigger);
  expect(click).toHaveBeenCalledOnce();
});

it.each(['like', 'collection'] as const)('retries %s and pages without duplicating handles', async kind => {
  const fetcher = vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(page([reader], true)).mockResolvedValueOnce(page([reader, { ...reader, name: 'May', handle: 'may' }]));
  vi.stubGlobal('fetch', fetcher);
  render(<MemoryRouter><WorkParticipants kind={kind} postID="9"><button>Action</button></WorkParticipants></MemoryRouter>);
  fireEvent.pointerEnter(screen.getByText('Action'), { pointerType: 'mouse' });
  fireEvent.click(await screen.findByText('Could not load. Retry'));
  fireEvent.click(await screen.findByText('Show more'));
  await waitFor(() => expect(screen.getByText('May')).toBeTruthy());
  expect(screen.getAllByText('Mira')).toHaveLength(1);
  expect(fetcher.mock.calls[2][0]).toContain(`kind=${kind}&offset=12`);
});

it('previews separate recent comments by one author and keeps the card action clickable', async () => {
  const fetcher = vi.fn().mockResolvedValue(page([
    { ...reader, commentId: '92', excerpt: 'A new thought' },
    { ...reader, commentId: '90', excerpt: '<em>Earlier</em>' },
  ]));
  vi.stubGlobal('fetch', fetcher);
  const click = vi.fn();
  render(<MemoryRouter><CardActionButton icon="chat-dots" label="Comments" value={2}
    preview={{ postID: '42', kind: 'comment' }} onClick={click} /></MemoryRouter>);
  const trigger = screen.getByRole('button', { name: /Comments/ });
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.pointerEnter(trigger, { pointerType: 'mouse' });
  expect(await screen.findByText('A new thought')).toBeTruthy();
  expect(screen.getByText('<em>Earlier</em>')).toBeTruthy();
  expect(screen.getAllByText('Mira')).toHaveLength(2);
  expect(fetcher.mock.calls[0][0]).toContain('/api/content/42/participants?kind=comment&offset=0');
  fireEvent.click(trigger);
  expect(click).toHaveBeenCalledOnce();
});

it('shows the individual rating, rejects out-of-range scores, and links to the reviewer', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(page([{ ...reader, score: 11 }]))
    .mockResolvedValueOnce(page([{ ...reader, score: 9 }]));
  vi.stubGlobal('fetch', fetcher);
  const click = vi.fn();
  render(<MemoryRouter><CardActionButton icon="star" label="Rate" value={1}
    preview={{ postID: '89', kind: 'rating' }} onClick={click} /></MemoryRouter>);
  const trigger = screen.getByRole('button', { name: /Rate/ });
  fireEvent.focus(trigger);
  fireEvent.click(await screen.findByText('Could not load. Retry'));
  expect(await screen.findByText('9 / 10')).toBeTruthy();
  expect(screen.getByText('Mira').closest('a')?.pathname).toBe('/@mira');
  expect(fetcher.mock.calls[0][0]).toContain('/api/content/89/participants?kind=rating&offset=0');
  fireEvent.click(trigger);
  expect(click).toHaveBeenCalledOnce();
});
