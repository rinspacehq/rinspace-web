import { publicEnv } from '@/app/config/env';

export type InteractionKind = 'like' | 'collection' | 'tip';
export type WorkParticipant = {
  handle: string;
  name: string;
  avatar: string;
  gifts?: { gift: string; count: number }[];
};
export type ParticipantPage = { items: WorkParticipant[]; hasMore: boolean };

function participant(value: unknown): value is WorkParticipant {
  if (!value || typeof value !== 'object') return false;
  const { handle, name, avatar, gifts } = value as WorkParticipant;
  return typeof name === 'string' && !!name && typeof handle === 'string' && !!handle && typeof avatar === 'string'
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
  if (!Array.isArray(page?.items) || !page.items.every(participant) || typeof page.hasMore !== 'boolean') {
    throw new Error('Invalid participants');
  }
  return page;
}
