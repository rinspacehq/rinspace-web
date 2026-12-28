import type { AnswerUserInfo } from './feed';
import { getStoredSession } from './phoneAuth';
import { cleanUserId } from '@/utils/routes';

type Lookup = { promise: Promise<AnswerUserInfo>; expires: number };
const profiles = new Map<string, Lookup>();

function keyFor(identity: string) {
  const session = getStoredSession();
  return [session?.sub || 'guest', session?.session_epoch, cleanUserId(identity).toLowerCase()].join(':');
}

function remember(key: string, promise: Promise<AnswerUserInfo>) {
  profiles.delete(key);
  if (profiles.size >= 128) profiles.delete(profiles.keys().next().value!);
  profiles.set(key, { promise, expires: Date.now() + 30_000 });
}

export function rememberProfile(identity: string, profile: AnswerUserInfo) {
  remember(keyFor(identity), Promise.resolve(profile));
}

// Feed hydration, subsequent tab updates and hover cards share one lookup.
// A failed request must not evict a newer follow-state update.
export function cachedProfile(identity: string) {
  const key = keyFor(identity);
  const existing = profiles.get(key);
  if (existing && existing.expires > Date.now()) return existing.promise;
  const request = import('@/services/domains/identity')
    .then(({ loadPersonalUserInfo }) => loadPersonalUserInfo(identity))
    .catch((error: unknown) => {
      if (profiles.get(key)?.promise === request) profiles.delete(key);
      throw error;
    });
  remember(key, request);
  return request;
}
