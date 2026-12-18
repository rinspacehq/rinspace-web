import { describe, expect, it } from 'vitest';
import { authoringIssue, contentEditDestination } from './contentEditDestination';

const article = { id: '41', authorUid: 'writer', type: 'blog' as const };
const book = { ...article, type: 'book' as const };
const meta = { bookTitle: 'Book', authors: [] };

describe('existing work editing', () => {
  it.each(['markdown', 'rin', 'typst'])('opens the existing %s article', editor => {
    const work = { ...article, editor, slug: 'not-the-id' };
    expect(contentEditDestination(work, 'writer')?.href).toMatch(/\/editor\/\?mode=managed&owner=a&repository=41$/);
  });
  it.each(['markdown', 'original', 'typst'] as const)('opens the existing %s book', kind => {
    expect(contentEditDestination({ ...book, book: { ...meta, kind } }, 'writer')?.href)
      .toMatch(/\/editor\/\?mode=managed&owner=b&repository=41$/);
  });
  it('keeps PDF forms distinct and hides retired external editing', () => {
    expect(contentEditDestination({ ...book, book: { ...meta, kind: 'original', pdfUrl: '/book.pdf' } }, 'writer')?.kind).toBe('pdf');
    expect(contentEditDestination({ ...book, book: { ...meta, kind: 'copyrighted' } }, 'writer')).toBeNull();
  });
  it('requires ownership even for administrators and rejects slugs', () => {
    expect(contentEditDestination(article, 'admin')).toBeNull();
    expect(contentEditDestination(article)).toBeNull();
    expect(contentEditDestination({ ...article, id: 'old-slug' }, 'writer')).toBeNull();
  });
  it.each(['pending', 'failed', 'awaiting_activation', 'deleting', 'unavailable'])('blocks %s projects', authoringState => {
    expect(contentEditDestination({ ...article, authoringState }, 'writer')).toBeNull();
  });
  it('handles older responses', () => {
    expect(authoringIssue({ ...article, publishStatus: 'repository_pending' })).toBe('pending');
    expect(contentEditDestination({ ...book, authoringState: 'ready' }, 'writer')?.kind).toBe('editor');
  });
});
