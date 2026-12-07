import { useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import LoadingState from '@/components/LoadingState';
import { loadContentDetail } from '@/services/domains/article';
import { getCurrentUser } from '@/services/profile';
import { navigateToOnlineEditorPath, onlineEditorCreatePath, onlineEditorProjectPath } from '@/utils/onlineEditor';

/** Legacy routes remain readable recovery entries; ordinary authoring opens TeXlyre. */
export default function TexlyreMarkdownEntry({ kind = 'article', contentRef = '', filePath, fallback }: {
  kind?: 'article' | 'book'; contentRef?: string; filePath?: string; fallback: ReactNode;
}) {
  const [params] = useSearchParams();
  const [legacy, setLegacy] = useState(params.get('legacy') === '1');
  const [failed, setFailed] = useState(false);
  const ref = contentRef || params.get('edit')?.trim() || '';
  useEffect(() => {
    if (legacy) return;
    let active = true;
    void (async () => {
      const user = await getCurrentUser();
      if (!active) return;
      if (!user) { setLegacy(true); return; }
      if (!ref) {
        const url = new URL(onlineEditorCreatePath(kind, 'markdown', true), window.location.origin);
        const folder = params.get('worksFolderId');
        if (folder) url.searchParams.set('worksFolderId', folder);
        navigateToOnlineEditorPath(url.href);
        return;
      }
      const post = await loadContentDetail(ref);
      if (!active) return;
      const url = new URL(onlineEditorProjectPath(kind === 'article' ? 'a' : 'b', post.id), window.location.origin);
      if (filePath) {
        url.searchParams.set('legacySection', filePath);
        // Existing book paths are passed as paths, never as a different project identity.
        if (filePath.endsWith('.md') && !filePath.split('/').some(segment => segment === '..' || segment.startsWith('.')))
          url.searchParams.set('file', `/${filePath.replace(/^\//, '')}`);
      }
      navigateToOnlineEditorPath(url.href);
    })().catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [filePath, kind, legacy, params, ref]);
  if (legacy || failed) return fallback;
  return <LoadingState />;
}
