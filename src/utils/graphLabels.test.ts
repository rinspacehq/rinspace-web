import { expect, test } from 'vitest';
import { graphLabels } from './graphLabels';

test('reserves space for a selected caption, keeps distant labels, and preserves the node data', () => {
  const tag = { id: 'tag', kind: 'tag', x: 100, y: 40, radius: 10, label: 'Topological spaces' };
  const item = { ...tag, id: 'work', kind: 'content', x: 120, label: 'An introduction to point-set topology' };
  const distant = { ...tag, id: 'distant', y: 200 };
  const nodes = [tag, item, distant];
  const labels = graphLabels(nodes, item.id, new Set([tag.id]));
  expect(labels.has(tag.id)).toBe(false);
  expect(labels.get(item.id)).toMatch(/…$/);
  expect(labels.get(distant.id)).toBe(distant.label);
  expect(nodes[0]).toBe(tag);
  expect(graphLabels(nodes, tag.id, new Set()).has(tag.id)).toBe(true);
});
