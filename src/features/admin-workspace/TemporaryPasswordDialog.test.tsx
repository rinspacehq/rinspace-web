import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ensureLocaleNamespaces, i18n } from '@/i18n';
import { issueTemporaryPassword, revokeTemporaryPassword } from '@/services/phoneAuth';
import TemporaryPasswordDialog from './TemporaryPasswordDialog';

vi.mock('@/services/phoneAuth', () => ({
  issueTemporaryPassword: vi.fn(),
  revokeTemporaryPassword: vi.fn(),
}));

const credential = 'rin_tmp_' + 'x'.repeat(24);
beforeEach(async () => {
  await ensureLocaleNamespaces('zh-CN', ['admin', 'common']);
  await act(async () => {
    await i18n.changeLanguage('zh-CN');
  });
  vi.mocked(issueTemporaryPassword).mockResolvedValue({
    password: credential,
    expiresAt: new Date(Date.now() + 900_000).toISOString(),
  });
  vi.mocked(revokeTemporaryPassword).mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

async function requestPassword() {
  render(<TemporaryPasswordDialog name="示例" targetUid="member-id" onClose={vi.fn()} />);
  expect(screen.getByText(/示例 · UID member-id/)).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(issueTemporaryPassword).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '签发临时密码' }));
}

test('issues for the selected member without an extra challenge and clears the displayed secret on revocation', async () => {
  await requestPassword();
  expect(await screen.findByText(credential)).toBeTruthy();
  expect(issueTemporaryPassword).toHaveBeenCalledWith('member-id');
  expect(JSON.stringify([sessionStorage, localStorage])).not.toContain(credential);
  fireEvent.click(screen.getByRole('button', { name: '撤销临时密码' }));
  await waitFor(() => expect(screen.queryByText(credential)).toBeNull());
  expect(revokeTemporaryPassword).toHaveBeenCalledWith('member-id');
  expect(screen.getByText('已撤销未使用的临时密码。')).toBeTruthy();
});

test('a denied request never displays a credential or retries automatically', async () => {
  vi.mocked(issueTemporaryPassword).mockRejectedValueOnce(new Error('denied'));
  await requestPassword();
  expect((await screen.findByRole('alert')).textContent).toContain('操作失败');
  expect(issueTemporaryPassword).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(credential)).toBeNull();
});
