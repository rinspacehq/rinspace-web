// Content feeds report the current page size in count. Personal Q&A reports
// a total. Never use either value as the only loop termination condition.
export async function readContentPages<T>(
  load: (page: number, size: number) => Promise<{ items: T[]; count: number }>,
  key: (item: T) => string,
  cancelled: () => boolean,
) {
  const size = 50;
  const items = new Map<string, T>();
  for (let page = 1; !cancelled(); page++) {
    const result = await load(page, size);
    const before = items.size;
    for (const item of result.items) {
      const id = key(item);
      if (!items.has(id)) items.set(id, item);
    }
    if (before === items.size || (result.items.length < size && result.count <= items.size)) break;
  }
  return [...items.values()];
}
