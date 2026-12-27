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
const day = 24 * 60 * 60 * 1000;
const expiresAt = new Date(Date.now() + day).toISOString();
beforeEach(async () => {
  await ensureLocaleNamespaces('zh-CN', ['admin', 'common']);
  await act(async () => {
    await i18n.changeLanguage('zh-CN');
  });
  vi.mocked(issueTemporaryPassword).mockResolvedValue({
    password: credential,
    expiresAt,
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
  expect(screen.getByText(/签发后 24 小时内限用一次/)).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(issueTemporaryPassword).not.toHaveBeenCalled();
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: '签发临时密码' }));
  });
}

test('issues for the selected member without an extra challenge and clears the displayed secret on revocation', async () => {
  await requestPassword();
  expect(await screen.findByText(credential)).toBeTruthy();
  expect(screen.getByText(/在网页选择/).textContent).toContain(new Date(expiresAt).toLocaleString('zh-CN'));
  expect(screen.queryByText(/登录后最多/)).toBeNull();
  expect(issueTemporaryPassword).toHaveBeenCalledWith('member-id');
  expect(JSON.stringify([sessionStorage, localStorage])).not.toContain(credential);
  fireEvent.click(screen.getByRole('button', { name: '撤销临时密码' }));
  await waitFor(() => expect(screen.queryByText(credential)).toBeNull());
  expect(revokeTemporaryPassword).toHaveBeenCalledWith('member-id');
  expect(screen.getByText('已撤销未使用的临时密码。')).toBeTruthy();
});

test('keeps the password visible until the next-day deadline returned by the server', async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(Date.parse(expiresAt) - day);
    await requestPassword();
    act(() => {
      vi.advanceTimersByTime(day - 1);
    });
    expect(screen.getByText(credential)).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByText(credential)).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('临时密码已过期');
  } finally {
    vi.useRealTimers();
  }
});

test('a denied request never displays a credential or retries automatically', async () => {
  vi.mocked(issueTemporaryPassword).mockRejectedValueOnce(new Error('denied'));
  await requestPassword();
  expect((await screen.findByRole('alert')).textContent).toContain('操作失败');
  expect(issueTemporaryPassword).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(credential)).toBeNull();
});
