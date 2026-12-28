import { useSyncExternalStore } from 'react';
import { getStoredSession } from '@/services/phoneAuth';

function subscribe(listener: () => void) {
  window.addEventListener('rinspace-session-changed', listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener('rinspace-session-changed', listener);
    window.removeEventListener('storage', listener);
  };
}

// A key invalidates local state on account transitions. Only the server
// authenticates a session, including when the hint is missing or stale.
export function useAccountKey() {
  return useSyncExternalStore(subscribe, () => getStoredSession()?.sub, () => undefined);
}
