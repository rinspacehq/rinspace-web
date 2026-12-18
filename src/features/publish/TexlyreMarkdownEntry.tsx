import { useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import LoadingState from '@/components/LoadingState';
import SiteTopbar from '@/components/SiteTopbarShell';
import { useFeatureTranslation } from '@/i18n/useFeatureTranslation';
import { loadContentDetail } from '@/services/domains/article';
import { getCurrentUser } from '@/services/profile';
import { contentEditDestination } from '@/utils/contentEditDestination';
import { navigateToOnlineEditorPath, onlineEditorCreatePath } from '@/utils/onlineEditor';

type Entry = {
  kind?: 'article' | 'book';
  format?: 'markdown' | 'latex' | 'typst';
  contentRef?: string;
  filePath?: string;
  allowPdf?: boolean;
  fallback: ReactNode;
};

function safeChapterPath(path: string) {
  const relative = path.replace(/^\//, '');
  return relative.endsWith('.md') && !relative.includes('\\') &&
    !relative.split('/').some(part => !part || part.startsWith('.')) ? relative : null;
}

// Explicit recovery is the only way to mount an old source editor.
export default function TexlyreEntry({
  kind = 'article', format = 'markdown', contentRef = '', filePath, allowPdf, fallback,
}: Entry) {
  const { t } = useFeatureTranslation('creator');
  const [params] = useSearchParams();
  const [attempt, setAttempt] = useState(0);
  const [outcome, setOutcome] = useState<'loading' | 'login' | 'failed' | 'unavailable' | 'pdf'>('loading');
  const ref = contentRef || params.get('edit')?.trim() || '';
  const recovery = params.get('legacy') === '1';
  useEffect(() => {
    if (recovery) return;
    let active = true;
    setOutcome('loading');
    void (async () => {
      const user = await getCurrentUser();
      if (!active) return;
      if (!user) return setOutcome('login');
      if (!ref) {
        const url = new URL(onlineEditorCreatePath(kind, format, format === 'markdown'), window.location.origin);
        const folder = params.get('worksFolderId');
        if (folder) url.searchParams.set('worksFolderId', folder);
        navigateToOnlineEditorPath(url.href);
        return;
      }
      const post = await loadContentDetail(ref);
      if (!active) return;
      const target = contentEditDestination(post, user.id);
      if (!target || post.type !== (kind === 'article' ? 'blog' : 'book')) return setOutcome('unavailable');
      if (target.kind === 'pdf') return setOutcome(allowPdf ? 'pdf' : 'unavailable');
      const url = new URL(target.href, window.location.origin);
      if (filePath) {
        const path = safeChapterPath(filePath);
        if (!path || post.book?.kind !== 'markdown') return setOutcome('unavailable');
        url.searchParams.set('legacySection', filePath);
        url.searchParams.set('file', `/${path}`);
      }
      navigateToOnlineEditorPath(url.href);
    })().catch(() => { if (active) setOutcome('failed'); });
    return () => { active = false; };
  }, [allowPdf, attempt, filePath, format, kind, params, recovery, ref]);
  if (recovery || outcome === 'pdf') return fallback;
  if (outcome === 'loading') return <LoadingState />;
  const retained = new URLSearchParams(params);
  retained.set('legacy', '1');
  return (
    <>
      <SiteTopbar />
      <main className="panel">
        <p role="alert">{t(outcome === 'login' ? 'auth.required' : outcome === 'failed' ? 'content.loadFailed' : 'content.unavailable')}</p>
        {outcome === 'login' && <a className="secondary-link" href="#login">{t('auth.signIn')}</a>}
        <button className="secondary-button" type="button" onClick={() => setAttempt(n => n + 1)}>
          {t('common.retry')}
        </button>
        {outcome === 'failed' && !allowPdf && (
          <a className="secondary-link" href={`?${retained}`}>{t('content.recover')}</a>
        )}
      </main>
    </>
  );
}
