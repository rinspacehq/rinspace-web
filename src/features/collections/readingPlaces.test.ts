import { expect, it, vi } from 'vitest';
import { rememberReadingPlace, subscribeReadingPlaces } from './collectionState';

it('updates only the subscribed book and account without touching collection requests', () => {
  const listener = vi.fn();
  const unsubscribe = subscribeReadingPlaces('reader', '42', listener);
  const place = { anchor: 'two', title: 'Two', current: 2, total: 5 };
  const key = 'rinspace:book-position:v1:reader:42';
  try {
    window.dispatchEvent(new StorageEvent('storage', { key: key + '0' }));
    window.dispatchEvent(new StorageEvent('storage', { key: key.replace('reader', 'other') }));
    expect(listener).not.toHaveBeenCalled();
    rememberReadingPlace('reader', '42', place);
    rememberReadingPlace('reader', '42', place);
    expect(listener).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new StorageEvent('storage', { key }));
    window.dispatchEvent(new Event('pageshow'));
    expect(listener).toHaveBeenCalledTimes(3);
  } finally {
    unsubscribe();
    localStorage.removeItem(key);
  }
  window.dispatchEvent(new StorageEvent('storage', { key }));
  expect(listener).toHaveBeenCalledTimes(3);
});
