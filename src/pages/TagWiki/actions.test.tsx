import { act, fireEvent, render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { ensureLocaleNamespaces, i18n } from '@/i18n';
import type { TagDetail } from '@/services/contracts';
import { loadTagDetail, loadTagSynonyms } from '@/services/domains/tag';
import { TagDetailWikiArticle, TagEditMenu, TagSocialActions } from '@/pages/TagDetail';
import TagWikiEditPage from '@/pages/TagWikiEdit';
import { openOnlineEditorProject } from '@/utils/onlineEditor';
import TagWikiPage from './index';

vi.mock('@/components/SiteTopbarShell', () => ({ default: () => null }));
vi.mock('@/components/SiteIcpLink', () => ({ default: () => null }));
vi.mock('@/features/tags/TagCreationFlow', () => ({ default: () => null }));
vi.mock('@/utils/onlineEditor', () => ({ openOnlineEditorProject: vi.fn() }));
vi.mock('@/services/domains/tag', () => ({
  loadTagDetail: vi.fn(),
  loadTagSynonyms: vi.fn(),
}));

const tag: TagDetail = {
  id: 5815,
  tagId: '5815',
  slug: 'weil-pairings',
  slugName: 'weil-pairings',
  name: 'Weil Pairings',
  displayName: 'Weil Pairings',
  excerpt: 'A pairing on torsion points.',
  originalText: '# Weil Pairings',
  parsedText: '<h1>Weil Pairings</h1>',
  html: '<h1>Weil Pairings</h1>',
  texSource: '',
  rendererFinal: true,
  followCount: 3,
  readCount: 17,
  questionCount: 2,
  status: 1,
  createdAt: '2026-09-01T00:00:00Z',
  updatedAt: '2026-09-02T00:00:00Z',
  usageExcerpt: 'A pairing on torsion points.',
  repositoryState: 'active',
  repositoryId: 12,
  parentTags: [],
  outgoingReferences: [],
  incomingReferences: [],
  outgoingObjectReferences: [],
  incomingObjectReferences: [],
};

beforeAll(async () => {
  await ensureLocaleNamespaces('zh-CN', ['reader']);
  await act(async () => {
    await i18n.changeLanguage('zh-CN');
  });
});

describe('tag Wiki source actions', () => {
  it('offers archive editing and the full Rinspace editor from one edit menu', async () => {
    const user = userEvent.setup();
    const view = render(
      <MemoryRouter>
        <TagEditMenu tag={tag} />
      </MemoryRouter>,
    );

    await user.click(view.getByRole('button', { name: '编辑' }));
    const archive = await view.findByRole('menuitem', { name: '编辑档案' });
    expect(archive.getAttribute('href')).toBe('/tags/5815/edit/weil-pairings');

    await user.click(view.getByRole('menuitem', { name: '在编辑器中打开' }));
    expect(openOnlineEditorProject).toHaveBeenCalledWith('tags', '5815');
  });

  it('opens the exact shared repository from Info while retaining source and history access', async () => {
    vi.mocked(loadTagDetail).mockResolvedValue(tag);
    vi.mocked(loadTagSynonyms).mockResolvedValue({ synonyms: [], memberActions: [] });

    const view = render(
      <HelmetProvider>
        <MemoryRouter initialEntries={['/tags/5815/info/weil-pairings']}>
          <Routes>
            <Route path="/tags/:tagId/info/:tagName" element={<TagWikiPage />} />
            <Route path="/tags/:tagId/edit/:tagName" element={<TagWikiEditPage />} />
          </Routes>
        </MemoryRouter>
      </HelmetProvider>,
    );

    const source = await view.findByRole('link', { name: '源码' });
    expect(source.getAttribute('href')).toBe('/repos/tags/5815/src/branch/main');
    expect(view.getByRole('link', { name: '查看历史' }).getAttribute('href'))
      .toBe('/repos/tags/5815/commits/branch/main');
    fireEvent.click(view.getByRole('button', { name: '在编辑器中打开' }));
    expect(openOnlineEditorProject).toHaveBeenCalledWith('tags', '5815');
    fireEvent.click(view.getByRole('link', { name: '编辑档案' }));
    fireEvent.click(await view.findByRole('button', { name: '在编辑器中打开' }));
    expect(openOnlineEditorProject).toHaveBeenCalledWith('tags', '5815');
    expect(view.getByRole('link', { name: '在新标签页打开 Gitea' }).getAttribute('href'))
      .toBe('/repos/tags/5815');
  });

  it('keeps the published Wiki body free of duplicate navigation actions', () => {
    const view = render(
      <MemoryRouter>
        <TagDetailWikiArticle tag={tag} intro={tag.excerpt} />
      </MemoryRouter>,
    );

    expect(view.getByRole('heading', { name: 'Weil Pairings' })).toBeTruthy();
    expect(view.container.querySelector('.tag-detail-wiki-head')).toBeNull();
    expect(view.queryByRole('link', { name: '详情' })).toBeNull();
    expect(view.queryByRole('link', { name: '编辑' })).toBeNull();
    expect(view.queryByRole('button', { name: '源码' })).toBeNull();
  });

  it('does not offer editor startup while the shared repository is pending', async () => {
    vi.mocked(loadTagDetail).mockResolvedValue({ ...tag, repositoryState: 'pending' });
    const view = render(
      <HelmetProvider>
        <MemoryRouter initialEntries={['/tags/5815/edit/weil-pairings']}>
          <Routes>
            <Route path="/tags/:tagId/edit/:tagName" element={<TagWikiEditPage />} />
          </Routes>
        </MemoryRouter>
      </HelmetProvider>,
    );
    expect(await view.findByRole('link', { name: '在新标签页打开 Gitea' })).toBeTruthy();
    expect(view.queryByRole('button', { name: '在编辑器中打开' })).toBeNull();
  });

  it('renders independent homepage-style Like and Follow actions', () => {
    const onLike = vi.fn();
    const onFollow = vi.fn();
    const view = render(
      <TagSocialActions
        isLiked
        likeCount={7}
        likeBusy={false}
        isFollower={false}
        followCount={11}
        followBusy={false}
        repositoryReady
        onLike={onLike}
        onFollow={onFollow}
      />,
    );

    const like = view.getByRole('button', { name: '已喜欢，7' });
    const follow = view.getByRole('button', { name: '收藏，11' });
    expect(like.getAttribute('aria-pressed')).toBe('true');
    expect(follow.getAttribute('aria-pressed')).toBe('false');
    expect(like.querySelector('.rin-community-action-icon--heart-fill')).not.toBeNull();
    expect(follow.querySelector('.rin-community-action-icon--bookmark')).not.toBeNull();
    expect((like.querySelector('.rin-community-action-icon--heart-fill') as HTMLElement).style.fontSize).toBe('1.25rem');
    expect((follow.querySelector('.rin-community-action-icon--bookmark') as HTMLElement).style.fontSize).toBe('1.25rem');
    fireEvent.click(like);
    fireEvent.click(follow);
    expect(onLike).toHaveBeenCalledOnce();
    expect(onFollow).toHaveBeenCalledOnce();
  });
});
