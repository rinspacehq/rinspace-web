import { expect, test } from 'vitest';
import { canLoadPublicBookFeatures, isPrivatePublication } from './contentPublicFeatures';

test('private and draft books do not request public-only social projections', () => {
  for (const repositoryStatus of ['private', 'draft']) {
    expect(canLoadPublicBookFeatures({ type: 'book', repositoryStatus })).toBe(false);
    expect(isPrivatePublication({ repositoryStatus })).toBe(true);
  }
  expect(canLoadPublicBookFeatures(null)).toBe(false);
});

test('private repository source does not hide a published public book', () => {
  expect(canLoadPublicBookFeatures({ type: 'book', repositoryStatus: 'published', sourceVisibility: 'private' })).toBe(true);
  expect(canLoadPublicBookFeatures({ type: 'book' })).toBe(true);
  expect(canLoadPublicBookFeatures({ type: 'blog', repositoryStatus: 'published' })).toBe(false);
});

test('effective visibility takes priority over repository publication intent', () => {
  for (const type of ['blog', 'book']) {
    const detail = { type, repositoryStatus: 'published', sourceVisibility: 'private' };
    for (const publishStatus of ['private', 'draft']) {
      expect(isPrivatePublication({ ...detail, publishStatus })).toBe(true);
      expect(canLoadPublicBookFeatures({ ...detail, publishStatus })).toBe(false);
    }
    expect(isPrivatePublication({ ...detail, publishStatus: 'published' })).toBe(false);
  }
});
