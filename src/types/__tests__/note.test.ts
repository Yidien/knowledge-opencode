import { describe, it, expect } from 'vitest';
import { createNote } from '../note';

describe('createNote', () => {
  it('should create a Note with all required fields', () => {
    const note = createNote({
      path: '/kb/foo.md',
      title: 'Foo',
    });

    expect(note.id).toBe('/kb/foo.md');
    expect(note.path).toBe('/kb/foo.md');
    expect(note.title).toBe('Foo');
    expect(note.tags).toEqual([]);
    expect(note.frontmatter).toEqual({});
    expect(note.wikiLinks).toEqual([]);
    expect(note.createdAt).toBeTruthy();
    expect(note.updatedAt).toBeTruthy();
  });

  it('should apply optional tags and frontmatter', () => {
    const note = createNote({
      path: '/kb/bar.md',
      title: 'Bar',
      tags: ['typescript', 'testing'],
      frontmatter: { author: 'me' },
    });

    expect(note.tags).toEqual(['typescript', 'testing']);
    expect(note.frontmatter).toEqual({ author: 'me' });
  });
});