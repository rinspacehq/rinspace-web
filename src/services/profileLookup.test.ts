import { expect, test, vi } from 'vitest';

const state = vi.hoisted(() => ({ viewer: 'one', load: vi.fn() }));
vi.mock('./phoneAuth', () => ({ getStoredSession: () => ({ sub: state.viewer }) }));
vi.mock('@/services/domains/identity', () => ({ loadPersonalUserInfo: state.load }));

import { cachedProfile } from './profileLookup';

test('shares author lookups across rerenders but separates viewers and retries a failed lookup', async () => {
  state.load.mockResolvedValueOnce({ rank: 3 }).mockRejectedValueOnce(new Error('busy')).mockResolvedValueOnce({ rank: 4 });
  const first = cachedProfile('alice');
  expect(cachedProfile('@Alice')).toBe(first);
  await first;
  expect(cachedProfile('alice')).toBe(first);
  expect(state.load).toHaveBeenCalledTimes(1);
  state.viewer = 'two';
  await expect(cachedProfile('alice')).rejects.toThrow('busy');
  await expect(cachedProfile('alice')).resolves.toEqual({ rank: 4 });
});
