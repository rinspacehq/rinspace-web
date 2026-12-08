import { publicEnv } from '@/app/config/env';

export function onlineEditorCreatePath(kind: 'article' | 'book', format: 'markdown' | 'latex' | 'typst', recoverNewDraft = false) {
  const query = new URLSearchParams({ create: kind, format });
  if (recoverNewDraft) query.set('legacyDraftRef', 'new');
  const origin = publicEnv.localRealClient ? 'https://rinspace.com' : '';
  return `${origin}/editor/?${query}`;
}

export function onlineEditorProjectPath(owner: 'a' | 'b' | 'tags', repository: string | number, recoverNewDraft = false) {
  const query = new URLSearchParams({ mode: 'managed', owner, repository: String(repository) });
  if (recoverNewDraft) query.set('legacyDraftRef', 'new');
  const origin = publicEnv.localRealClient ? 'https://rinspace.com' : '';
  return `${origin}/editor/?${query}`;
}

export function openOnlineEditorProject(owner: 'a' | 'b' | 'tags', repository: string | number, recoverNewDraft = false) {
  navigateToOnlineEditorPath(onlineEditorProjectPath(owner, repository, recoverNewDraft));
}

export function navigateToOnlineEditorPath(path: string) {
  window.location.assign(path);
}
