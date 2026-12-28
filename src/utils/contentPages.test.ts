import { describe, expect, it, vi } from 'vitest';

import { readContentPages } from './contentPages';

describe('readContentPages', () => {
  it.each([0, 36, 37, 50, 51, 100, 101])('reads %i items when count is a page length', async (length) => {
    const rows = Array.from({ length }, (_, id) => String(id));
    const load = vi.fn(async (page: number, size: number) => {
      const items = rows.slice((page - 1) * size, page * size);
      return { items, count: items.length };
    });
    expect(await readContentPages(load, id => id, () => false)).toEqual(rows);
    expect(load).toHaveBeenCalledTimes(Math.floor(length / 50) + 1);
  });

  it('deduplicates overlapping pages and stops when a full page repeats', async () => {
    const ids = Array.from({ length: 50 }, (_, id) => String(id));
    const load = vi.fn(async (page: number) => ({
      count: 50, items: page === 1 ? ids : [...ids.slice(1), '50'],
    }));
    expect(await readContentPages(load, id => id, () => false)).toEqual([...ids, '50']);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('does not start another page after account navigation', async () => {
    let cancelled = false;
    const load = vi.fn(async () => {
      cancelled = true;
      return { items: ['a'], count: 100 };
    });
    await readContentPages(load, id => id, () => cancelled);
    expect(load).toHaveBeenCalledTimes(1);
  });
});
