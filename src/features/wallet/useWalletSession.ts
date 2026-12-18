import { useEffect, useState } from 'react';
import { getCurrentAuthUser, getSessionPresentation } from '@/services/phoneAuth';

type Session = { status: 'loading' } | { status: 'anonymous' } | { status: 'error' } | { status: 'ready'; uid: string };
export function useWalletSession() {
  const [session, setSession] = useState<Session>({ status: 'loading' });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let current = 0;
    const restore = () => {
      const request = ++current;
      setSession({ status: 'loading' });
      void getCurrentAuthUser().then(user => {
        if (request !== current) return;
        if (user?.id) setSession({ status: 'ready', uid: user.id });
        else if (user || getSessionPresentation() === 'temporarily_unavailable') setSession({ status: 'error' });
        else setSession({ status: 'anonymous' });
      }).catch(() => { if (request === current) setSession({ status: 'error' }); });
    };
    window.addEventListener('rinspace-session-changed', restore);
    restore();
    return () => { current++; window.removeEventListener('rinspace-session-changed', restore); };
  }, [revision]);
  return { session, retry: () => setRevision(value => value + 1) };
}
