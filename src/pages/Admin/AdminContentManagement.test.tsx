import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { ToastProvider } from 'components/ui';
import { ensureLocaleNamespaces, i18n } from '@/i18n';
import type { FeedItem } from '@/services/contracts';

const adminApi = vi.hoisted(() => ({
  adminDeleteContent: vi.fn(),
  adminUpdateAnswerStatus: vi.fn(),
  adminUpdateContentStatus: vi.fn(),
  adminUpdateContentTags: vi.fn(),
  adminUpdateQuestionStatus: vi.fn(),
  adminUpdateUserStatus: vi.fn(),
  loadAdminAnswerPage: vi.fn(),
  loadAdminContentPage: vi.fn(),
  loadAdminQuestionPage: vi.fn(),
  loadAdminUserPage: vi.fn(),
}));
const groupApi = vi.hoisted(() => ({ loadCultivationPermissions: vi.fn(), updateCultivationPermissions: vi.fn() }));
const questionApi = vi.hoisted(() => ({ operateQuestion: vi.fn(), reopenQuestion: vi.fn() }));
const verification = vi.hoisted(() => ({
  beginIdentityStepUp: vi.fn(),
  completeIdentityStepUp: vi.fn(),
  issueTemporaryPassword: vi.fn(),
}));
vi.mock('@/services/phoneAuth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/phoneAuth')>()),
  ...verification,
}));
const tagApi = vi.hoisted(() => ({ deleteTag: vi.fn(), loadTagPage: vi.fn() }));

vi.mock('@/services/domains/admin', () => adminApi);
vi.mock('@/services/domains/group', () => groupApi);
vi.mock('@/services/domains/question', () => questionApi);
vi.mock('@/services/domains/tag', () => tagApi);

import { AdminContentManagement } from './index';

const blog: FeedItem = {
  id: 'blog-7',
  type: 'blog',
  title: '待删除文章',
  author: 'Rin Author',
  authorId: 'author-1',
  createdAt: '2026-09-20T08:00:00Z',
  updatedAt: '2026-09-20T08:00:00Z',
  meta: '文章',
  excerpt: '待删除正文摘要',
  tags: ['analysis'],
  interactions: '12 阅读',
  heat: '',
  publishStatus: 'published',
  repositoryStatus: 'published',
  sourceVisibility: 'open',
};

async function switchLanguage(language: 'en' | 'zh-CN') {
  await act(async () => {
    await i18n.changeLanguage(language);
  });
}

beforeAll(async () => {
  await ensureLocaleNamespaces('en', ['admin', 'identity', 'common']);
  await ensureLocaleNamespaces('zh-CN', ['admin', 'identity', 'common']);
});

beforeEach(async () => {
  await switchLanguage('zh-CN');
  adminApi.loadAdminContentPage.mockReset();
  adminApi.loadAdminContentPage.mockResolvedValue({ count: 1, items: [blog] });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  await switchLanguage('zh-CN');
});

describe('AdminContentManagement localization', () => {
  it('offers temporary passwords only on normal member rows and issues for the selected UID', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    const member = { user_id: 'target', username: 'target', role_name: 'member', display_name: '示例成员',
      status: 'normal', rank: 1, avatar: '', created_at: 1_700_000_000, e_mail: '' };
    adminApi.loadAdminUserPage.mockResolvedValue({ count: 4, items: [
      member,
      { ...member, user_id: 'staff', username: 'staff', role_name: 'moderator' },
      { ...member, user_id: 'admin', username: 'admin', role_name: 'admin' },
      { ...member, user_id: 'suspended', username: 'suspended', status: 'suspended' },
    ] });
    verification.issueTemporaryPassword.mockResolvedValue({
      password: 'rin_tmp_' + 'x'.repeat(24), expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    });
    render(<MemoryRouter><ToastProvider>
      <AdminContentManagement isAdmin section="users" onSectionChange={vi.fn()} />
    </ToastProvider></MemoryRouter>);
    const buttons = await screen.findAllByRole('button', { name: '临时密码' });
    expect(buttons).toHaveLength(1);
    await user.click(buttons[0]);
    expect(screen.getByText(/示例成员 · UID target/)).toBeTruthy();
    expect(verification.issueTemporaryPassword).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: '签发临时密码' }));
    expect(verification.issueTemporaryPassword).toHaveBeenCalledWith('target');
    expect(verification.beginIdentityStepUp).not.toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: '复制密码' })).toBeTruthy();
  });

  it('keeps active content and retires legacy tabs across a live language switch', async () => {
    render(
      <MemoryRouter>
        <ToastProvider>
          <AdminContentManagement isAdmin section="blogs" onSectionChange={vi.fn()} />
        </ToastProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: '待删除文章' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: '问答' })).toBeNull();
    expect(screen.queryByRole('tab', { name: '回答' })).toBeNull();
    expect(screen.queryByRole('tab', { name: '讨论' })).toBeNull();
    expect(screen.queryByRole('tab', { name: '动态' })).toBeNull();

    await switchLanguage('en');

    expect(screen.getByRole('tab', { name: 'Articles' }).getAttribute('data-state')).toBe('active');
    expect(screen.getByRole('heading', { name: '待删除文章' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Q&A' })).toBeNull();
  });

  it('deletes managed content after confirmation without opening step-up verification', async () => {
    const user = userEvent.setup();
    adminApi.loadAdminContentPage.mockResolvedValue({ count: 1, items: [blog] });
    adminApi.adminDeleteContent.mockResolvedValue({
      id: blog.id,
      status: 'deleted',
      repositoryStatus: 'deleted',
      sourceVisibility: 'private',
      item: blog,
    });
    render(
      <MemoryRouter>
        <ToastProvider>
          <AdminContentManagement isAdmin section="blogs" onSectionChange={vi.fn()} />
        </ToastProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: '待删除文章' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: '管理操作' }));
    await user.click(await screen.findByRole('menuitem', { name: '删除' }));
    await user.click(await screen.findByRole('button', { name: '确认删除' }));

    expect(adminApi.adminDeleteContent).toHaveBeenCalledWith({ id: 'blog-7', type: 'blog' });
    expect(screen.queryByRole('heading', { name: '待删除文章' })).toBeNull();
  });
  it('requires verification for the exact tag before deleting', async () => {
    const user = userEvent.setup();
    const tag = { tagId: '78', slugName: 'geometry', displayName: '几何', questionCount: 0, followCount: 0 };
    tagApi.loadTagPage.mockResolvedValue({ count: 1, items: [tag] });
    verification.beginIdentityStepUp.mockResolvedValue({ challengeId: 'challenge' });
    verification.completeIdentityStepUp.mockResolvedValue('proof');
    render(<MemoryRouter><ToastProvider>
      <AdminContentManagement isAdmin section="tags" onSectionChange={vi.fn()} />
    </ToastProvider></MemoryRouter>);
    await user.click(await screen.findByRole('button', { name: '删除' }));
    await user.click(await screen.findByRole('button', { name: '确认删除' }));
    await waitFor(() => expect(verification.beginIdentityStepUp).toHaveBeenCalledWith('tag_delete', '78'));
    expect(tagApi.deleteTag).not.toHaveBeenCalled();
    await user.type(await screen.findByLabelText('短信验证码'), '123456');
    await user.click(screen.getByRole('button', { name: '验证并删除' }));
    expect(verification.completeIdentityStepUp).toHaveBeenCalledWith('tag_delete', '78', 'challenge', '123456');
    await waitFor(() => expect(tagApi.deleteTag).toHaveBeenCalledWith({ tagId: '78', slugName: 'geometry' }, 'proof'));
  });

  it('searches all matching articles and tags through their paginated APIs', async () => {
    const user = userEvent.setup();
    adminApi.loadAdminContentPage.mockResolvedValue({ count: 1, items: [blog] });
    tagApi.loadTagPage.mockResolvedValue({ count: 0, items: [] });
    const view = render(<MemoryRouter><ToastProvider>
      <AdminContentManagement isAdmin section="blogs" onSectionChange={vi.fn()} />
    </ToastProvider></MemoryRouter>);
    await screen.findByRole('heading', { name: blog.title });
    await user.type(screen.getByRole('searchbox', { name: '搜索标题或内容' }), '代数');
    await user.click(screen.getByRole('button', { name: '搜索' }));
    await waitFor(() => expect(adminApi.loadAdminContentPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: 'blog', page: 1, query: '代数' }),
    ));
    view.rerender(<MemoryRouter><ToastProvider>
      <AdminContentManagement isAdmin section="tags" onSectionChange={vi.fn()} />
    </ToastProvider></MemoryRouter>);
    const search = await screen.findByRole('searchbox', { name: '搜索标签名称' });
    await user.type(search, '分析');
    await user.click(screen.getByRole('button', { name: '搜索' }));
    await waitFor(() => expect(tagApi.loadTagPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 1, slugName: '分析' }),
    ));
  });

});
