import { useEffect, useState } from 'react';

import { loadContentFeed } from '@/services/domains/article';
import { loadPersonalQuestionPage } from '@/services/domains/identity';
import { readContentPages } from '@/utils/contentPages';

type SectionLoader<T> = (username: string, cancelled: () => boolean) => Promise<T[]>;

// One request lifecycle per section. An unavailable historical feed must
// never discard current works or delay the account header.
export function useContentSection<T>(username: string, load: SectionLoader<T>) {
  const [items, setItems] = useState<T[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!username) return;
    let cancelled = false;
    setState('loading');
    void load(username, () => cancelled).then((next) => {
      if (cancelled) return;
      setItems(next);
      setState('ready');
    }).catch(() => {
      if (!cancelled) setState('error');
    });
    return () => { cancelled = true; };
  }, [username, load, revision]);
  return { items, setItems, state, retry: () => setRevision((n) => n + 1) };
}

export function authorFeed(type: 'blog' | 'book' | 'forum' | 'status', includeDrafts = false) {
  return (username: string, cancelled: () => boolean) => readContentPages(
    (page, size) => loadContentFeed({ type, username, page, size, ...(includeDrafts ? { includeDrafts } : {}) }),
    (item) => item.id, cancelled,
  );
}

export function authorQuestions(username: string, cancelled: () => boolean) {
  return readContentPages(
    (page, pageSize) => loadPersonalQuestionPage({ username, page, pageSize }),
    (item) => item.question_id || item.id, cancelled,
  );
}
