import { publicEnv } from '@/app/config/env';

export type InteractionKind = 'like' | 'collection' | 'tip' | 'comment' | 'rating';
export type WorkParticipant = {
  handle: string;
  name: string;
  avatar: string;
  commentId?: string;
  excerpt?: string;
  score?: number;
  gifts?: { gift: string; count: number }[];
};
export type ParticipantPage = { items: WorkParticipant[]; hasMore: boolean };

function participant(value: unknown, kind: InteractionKind): value is WorkParticipant {
  if (!value || typeof value !== 'object') return false;
  const { handle, name, avatar, gifts, score, commentId, excerpt } = value as WorkParticipant;
  return typeof name === 'string' && !!name && typeof handle === 'string' && !!handle && typeof avatar === 'string'
    && (kind !== 'rating' || (typeof score === 'number' && Number.isInteger(score) && score >= 1 && score <= 10))
    && (kind !== 'comment' || (typeof commentId === 'string' && /^[1-9]\d*$/.test(commentId) && typeof excerpt === 'string'))
    && (gifts === undefined || (Array.isArray(gifts) && gifts.length <= 6 && gifts.every(
      entry => entry && typeof entry.gift === 'string' && Number.isSafeInteger(entry.count) && entry.count > 0,
    )));
}

export async function loadWorkParticipants(postID: string, kind: InteractionKind, offset: number, signal: AbortSignal): Promise<ParticipantPage> {
  if (!/^[1-9]\d*$/.test(postID)) throw new Error('Invalid work');
  const params = new URLSearchParams({ kind, offset: String(offset) });
  const response = await fetch(`${publicEnv.publicBasePath || ''}/api/content/${postID}/participants?${params}`, {
    signal, credentials: 'omit', cache: 'no-store', redirect: 'error', headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error('Participants unavailable');
  const page: ParticipantPage = await response.json();
  if (!Array.isArray(page?.items) || !page.items.every(item => participant(item, kind)) || typeof page.hasMore !== 'boolean') {
    throw new Error('Invalid participants');
  }
  return page;
}
