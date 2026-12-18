import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureLocaleNamespaces, i18n } from '@/i18n';
import { loadWalletSummary, loadWalletPolicy, previewWalletTip, createWalletTip, WalletCommandError } from './api';
import { readPendingTip, savePendingTip } from './pendingTip';
import { parseWalletPublicPolicy } from './publicPolicy';
import type { WalletOperation } from './response';
import TipForm, { type TipTarget } from './TipForm';

vi.mock('@/app/providers/ThemeProvider', () => ({ useTheme: () => ({ resolved: 'light' }) }));
vi.mock('./api', async original => ({ ...await original<typeof import('./api')>(), loadWalletSummary: vi.fn(), loadWalletPolicy: vi.fn(), previewWalletTip: vi.fn(), createWalletTip: vi.fn() }));
const id = '12345678-1234-4234-8234-123456789abc';
const policy = parseWalletPublicPolicy({ policy_version: '2', recharge: { enabled: false, fen_per_shangong: '10', daily_limit_fen: '100000' }, tip: { enabled: true, single_limit: '100', daily_limit: '1000' }, conversion: { enabled: false, bound_group: '10', ordinary_group: '7' } });
const target: TipTarget = { contentType: 'book', postID: '42' };
const preview = { preview_id: id, expires_at: '2099-01-01T00:00:00Z', content: { content_type: 'book' as const, post_id: '42', title: 'An original Typst book' }, recipient: { uid: 'author', display_name: 'Author from server' }, quantity: '10', policy_version: '2', eligibility_version: '1' };
type TipOperation = Extract<WalletOperation, { kind: 'tip' }>;
const operation: TipOperation = { operation_id: id, kind: 'tip', state: 'COMPLETED', version: '2', created_at: '2026-09-19T16:00:00Z' };
beforeEach(async () => {
  vi.resetAllMocks(); sessionStorage.clear(); await ensureLocaleNamespaces('en', ['wallet']); await i18n.changeLanguage('en');
  vi.mocked(loadWalletSummary).mockRejectedValue(new Error('Balance unavailable'));
  vi.mocked(loadWalletPolicy).mockResolvedValue(policy); vi.mocked(previewWalletTip).mockResolvedValue(preview); vi.mocked(createWalletTip).mockResolvedValue(operation);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const mount = (uid = 'user-a', work: TipTarget | undefined = target) => render(<MemoryRouter><TipForm uid={uid} target={work} /></MemoryRouter>);
async function giftButton(name = 'Wish Lantern 10 Shangong') {
  await waitFor(() => expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(false));
  return screen.getByRole('button', { name });
}
async function confirm() {
  fireEvent.click(await giftButton());
  await giftButton('Send · 10 Shangong');
}
describe('tip confirmation and original-request recovery', () => {
  it.each(['blog', 'book'] as const)('identifies the author before offering gifts on their own %s', async contentType => {
    mount('author', { contentType, postID: '42', authorUid: 'author' });
    await screen.findByText('You cannot tip your own work.');
    expect(screen.queryByRole('button')).toBeNull();
    expect(loadWalletSummary).not.toHaveBeenCalled();
    expect(loadWalletPolicy).not.toHaveBeenCalled();
    expect(previewWalletTip).not.toHaveBeenCalled();
    expect(createWalletTip).not.toHaveBeenCalled();
  });
  it.each([
    ['PERMISSION_DENIED', 'This account cannot send tips.'],
    ['CONTENT_UNAVAILABLE', 'This work cannot receive tips right now.'],
    ['DAILY_LIMIT', 'Daily tip limit reached.'],
    ['RESULT_UNKNOWN', 'The action could not be completed. Try again shortly.'],
  ])('does not report %s as an expired preview', async (code, message) => {
    vi.mocked(previewWalletTip).mockRejectedValueOnce(new WalletCommandError(code));
    mount();
    fireEvent.click(await giftButton());
    expect((await screen.findByRole('alert')).textContent).toBe(message);
    expect(createWalletTip).not.toHaveBeenCalled();
    await confirm();
  });
  it('confirms the server work, author and integer quantity without yuan or identity forms', async () => {
    mount(); await confirm(); expect(createWalletTip).not.toHaveBeenCalled();
    expect(screen.getByText(preview.content.title)).toBeTruthy(); expect(screen.getByText('To Author from server')).toBeTruthy(); expect(screen.getByText('Wish Lantern')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Send · 10 Shangong' })); await screen.findByText('Tip completed');
    expect(createWalletTip).toHaveBeenCalledOnce(); expect(readPendingTip('user-a')).toBeNull(); expect(screen.queryByText(/CNY|RMB|phone number|real name/i)).toBeNull();
  });
  it('recovers a lost response from the wallet, without automatic posting or a new target', async () => {
    vi.mocked(createWalletTip).mockRejectedValueOnce(new WalletCommandError('RESULT_UNKNOWN'));
    const first = mount(); await confirm(); fireEvent.click(screen.getByRole('button', { name: 'Send · 10 Shangong' }));
    await screen.findByText(/Result pending/); const pending = readPendingTip('user-a'); expect(pending?.preview).toBe(id); expect(readPendingTip('user-b')).toBeNull();
    first.unmount(); render(<MemoryRouter><TipForm uid="user-a" /></MemoryRouter>);
    await screen.findByText('Tip pending'); expect(createWalletTip).toHaveBeenCalledOnce(); expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Verify original request' })); await screen.findByText('Tip completed');
    expect(vi.mocked(createWalletTip).mock.calls[1].slice(0, 3)).toEqual(['user-a', pending?.key, id]);
  });
  it('serializes double clicks and ignores responses after account unmount', async () => {
    let finish: (value: TipOperation) => void = () => {};
    vi.mocked(createWalletTip).mockReturnValue(new Promise<TipOperation>(resolve => { finish = resolve; }));
    const first = mount(); await confirm(); const button = screen.getByRole('button', { name: 'Send · 10 Shangong' }); fireEvent.click(button); fireEvent.click(button);
    await waitFor(() => expect(createWalletTip).toHaveBeenCalledOnce()); first.unmount(); mount('user-b'); await giftButton();
    await act(async () => finish(operation)); expect(screen.queryByText('Tip completed')).toBeNull(); expect(readPendingTip('user-a')).not.toBeNull();
  });
  it.each(['blog', 'book'] as const)('only offers the six fixed gifts for %s and requires explicit confirmation', async contentType => {
    const items = [
      ['Cloud Pillow', '1'], ['Cushion', '5'], ['Wish Lantern', '10'],
      ['Snow Globe', '20'], ['Crystal Ball', '50'], ['Music Box', '100'],
    ];
    mount('user-a', { contentType, postID: '42' });
    for (const [name, quantity] of items) {
      const button = await giftButton(name + ' ' + quantity + ' Shangong');
      expect(screen.getAllByRole('button', { pressed: false }).length).toBeGreaterThanOrEqual(5);
      expect(screen.queryByRole('textbox')).toBeNull();
      expect(screen.queryByRole('spinbutton')).toBeNull();
      vi.mocked(previewWalletTip).mockResolvedValueOnce({
        ...preview, quantity, content: { ...preview.content, content_type: contentType },
      });
      fireEvent.click(button);
      await giftButton('Send · ' + quantity + ' Shangong');
      expect(previewWalletTip).toHaveBeenLastCalledWith('user-a', expect.any(String), contentType, '42', quantity, expect.any(AbortSignal));
      expect(screen.getByText(name)).toBeTruthy();
      expect(screen.getAllByRole('button', { pressed: true })).toEqual([button]);
      expect(screen.getAllByRole('button', { pressed: false })).toHaveLength(5);
    }
    expect(createWalletTip).not.toHaveBeenCalled();
    expect(previewWalletTip).toHaveBeenCalledTimes(6);
  });
  it('blocks tiers above the single tip limit and serializes preview requests', async () => {
    vi.mocked(loadWalletPolicy).mockResolvedValue({ ...policy, tip: { ...policy.tip, single_limit: '20' } });
    mount();
    const enabled = await giftButton();
    const blocked = screen.getByRole('button', { name: 'Crystal Ball 50 Shangong' }) as HTMLButtonElement;
    expect(blocked.disabled).toBe(true);
    fireEvent.click(blocked);
    expect(previewWalletTip).not.toHaveBeenCalled();
    fireEvent.click(enabled);
    fireEvent.click(enabled);
    await giftButton('Send · 10 Shangong');
    expect(previewWalletTip).toHaveBeenCalledOnce();
    expect(createWalletTip).not.toHaveBeenCalled();
  });
  it('keeps the newest selection when an older preview arrives late', async () => {
    let finish: (value: typeof preview) => void = () => {};
    vi.mocked(previewWalletTip).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    mount();
    fireEvent.click(await giftButton('Cloud Pillow 1 Shangong'));
    expect((screen.getByRole('button', { name: 'Send · 1 Shangong' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(await giftButton());
    await giftButton('Send · 10 Shangong');
    expect(vi.mocked(previewWalletTip).mock.calls[0][5].aborted).toBe(true);
    await act(async () => finish({ ...preview, quantity: '1', preview_id: '12345678-1234-4234-8234-123456789abd' }));
    fireEvent.click(await giftButton('Send · 10 Shangong'));
    await screen.findByText('Tip completed');
    expect(vi.mocked(createWalletTip).mock.calls[0][2]).toBe(id);
  });
  it('offers top-up only for insufficient ordinary balance, never automatically submitting', async () => {
    vi.mocked(loadWalletPolicy).mockResolvedValue({ ...policy, recharge: { ...policy.recharge, enabled: true } });
    vi.mocked(loadWalletSummary).mockResolvedValue({
      ordinary: { total: '20', available: '10', reserved: '10', restricted: '0' },
      bound: { total: '500', available: '500', reserved: '0', restricted: '0' },
      policy_version: '2', watermark: '3',
      quota: { date: '2026-09-20', limit_fen: '100000', confirmed_fen: '0', unresolved_fen: '0', remaining_fen: '100000' },
    });
    mount();
    fireEvent.click(await giftButton('Snow Globe 20 Shangong'));
    expect(screen.getByRole('link', { name: 'Top up' }).getAttribute('href')).toBe('/wallet?view=recharge');
    expect(previewWalletTip).not.toHaveBeenCalled();
    await confirm();
    expect(screen.queryByRole('link', { name: 'Top up' })).toBeNull();
    expect(createWalletTip).not.toHaveBeenCalled();
  });
  it('does not treat an unavailable balance as zero and handles a server-side shortfall', async () => {
    vi.mocked(previewWalletTip).mockRejectedValueOnce(new WalletCommandError('INSUFFICIENT_AVAILABLE'));
    mount();
    fireEvent.click(await giftButton('Music Box 100 Shangong'));
    await screen.findByText('Insufficient balance');
    expect((screen.getByRole('button', { name: 'Send · 100 Shangong' }) as HTMLButtonElement).disabled).toBe(true);
    await confirm();
    expect(screen.queryByText('Insufficient balance')).toBeNull();
    expect(createWalletTip).not.toHaveBeenCalled();
  });
  it('blocks storage failures and another unresolved original before submitting', async () => {
    mount(); await confirm(); savePendingTip('user-a', { key: '12345678-1234-4234-8234-123456789abd', preview: id });
    fireEvent.click(screen.getByRole('button', { name: 'Send · 10 Shangong' })); await screen.findByText(/Cannot save the original request/); expect(createWalletTip).not.toHaveBeenCalled();
  });
  it('keeps unresolved commands across CSRF denial and only resets definitive business rejection', async () => {
    vi.mocked(createWalletTip).mockRejectedValueOnce(new WalletCommandError('PERMISSION_DENIED')).mockRejectedValueOnce(new WalletCommandError('CONFIRMATION_STALE'));
    mount(); await confirm(); fireEvent.click(screen.getByRole('button', { name: 'Send · 10 Shangong' })); await screen.findByText(/Result pending/);
    expect(screen.queryByRole('button', { name: 'Return to preview' })).toBeNull(); fireEvent.click(screen.getByRole('button', { name: 'Verify original request' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Return to preview' })); await giftButton(); expect(readPendingTip('user-a')).toBeNull();
  });
  it('blocks expired confirmation and a disabled policy', async () => {
    vi.mocked(previewWalletTip).mockResolvedValue({ ...preview, expires_at: '2020-01-01T00:00:00Z' });
    const first = mount(); await confirm(); fireEvent.click(screen.getByRole('button', { name: 'Send · 10 Shangong' })); await screen.findByText(/Preview expired/); expect(createWalletTip).not.toHaveBeenCalled();
    first.unmount(); vi.mocked(loadWalletPolicy).mockResolvedValue({ ...policy, tip: { enabled: false } }); mount(); await screen.findByText('Not available yet'); expect(screen.queryByRole('textbox')).toBeNull();
  });
});
