import { useEffect, useRef, useState } from 'react';

import type { DirectoryMode } from '@/components/DirectoryStreamCard';
import { useAccountKey } from '@/features/identity/useAccountKey';
import type { FeedItem } from '@/services/contracts';
import { messageFromError } from '@/services/errors';

type DirectoryLoader = (mode: DirectoryMode, page: number, size: number) => Promise<FeedItem[]>;
const size = 36;

export function useDirectoryPages(mode: DirectoryMode, load: DirectoryLoader, type: 'blog' | 'book') {
  const account = useAccountKey();
  const seen = useRef(new Set<string>());
  const [items, setItems] = useState<FeedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [failed, setFailed] = useState(false);
  const [more, setMore] = useState(false);
  const [request, setRequest] = useState({ mode, account, page: 1 });

  useEffect(() => {
    if (request.mode !== mode || request.account !== account) {
      seen.current.clear();
      setItems([]);
      setMore(false);
      setRequest({ mode, account, page: 1 });
      return;
    }
    if (mode === 'saved') return;
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    setError('');
    void load(mode, request.page, size).then((rows) => {
      if (cancelled) return;
      const additions = rows.filter((item) => {
        if (item.type !== type || seen.current.has(item.id)) return false;
        seen.current.add(item.id);
        return true;
      });
      setItems((previous) => [...previous, ...additions]);
      setMore(mode !== 'following' && rows.length === size && additions.length > 0);
    }).catch((failure) => {
      if (cancelled) return;
      setFailed(true);
      setError(messageFromError(failure, type === 'book' ? 'discovery.booksLoadFailed' : 'discovery.blogsLoadFailed'));
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [account, load, mode, request, type]);

  return {
    items, setItems, loading, error, setError, failed, more,
    next: () => setRequest({ mode, account, page: request.page + (failed ? 0 : 1) }),
  };
}
