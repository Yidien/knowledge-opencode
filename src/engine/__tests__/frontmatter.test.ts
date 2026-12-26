import { describe, it, expect, vi } from 'vitest';
import { extractFrontmatter, hasFrontmatter } from '../frontmatter';

describe('extractFrontmatter', () => {
  it('parses tags from inline array format', () => {
    const content = '---\ntags: [test, documentation]\n---\n\n# My Note';
    const fm = extractFrontmatter(content);
    expect(fm).not.toBeNull();
    expect(fm!.tags).toEqual(['test', 'documentation']);
  });

  it('returns null when no frontmatter exists', () => {
    const content = '# Just a heading\n\nSome content.';
    expect(extractFrontmatter(content)).toBeNull();
  });

  it('returns null for malformed YAML and logs error', () => {
    const content = '---\nunbalanced: [a, b\n---\n\nContent';
    // Should not throw, should return null
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fm = extractFrontmatter(content);
    expect(fm).toBeNull();
    expect(spy).toHaveBeenCalled();
    expect(spy.mock.calls[0][0]).toContain('[UNKNOWN]');
    spy.mockRestore();
  });

  it('returns empty tags for empty frontmatter', () => {
    const content = '---\n---\n\nContent without frontmatter data.';
    const fm = extractFrontmatter(content);
    expect(fm).not.toBeNull();
    expect(fm!.tags).toEqual([]);
  });

  it('extracts title from frontmatter', () => {
    const content = '---\ntitle: My Note\n---\n\n# Heading';
    const fm = extractFrontmatter(content);
    expect(fm).not.toBeNull();
    expect(fm!.title).toBe('My Note');
  });

  it('preserves extra unknown fields in the returned object', () => {
    const content = '---\ntitle: Test\ntags: [dev]\ncreated: 2024-01-01\nauthor: Alice\n---\n\nContent';
    const fm = extractFrontmatter(content);
    expect(fm).not.toBeNull();
    expect(fm!.tags).toEqual(['dev']);
    expect(fm!.title).toBe('Test');
    expect(fm!.created).toBe('2024-01-01');
    expect(fm!.author).toBe('Alice');
  });

  it('returns null for empty content', () => {
    expect(extractFrontmatter('')).toBeNull();
  });

  it('parses tags from list format', () => {
    const content = '---\ntags:\n  - javascript\n  - typescript\n  - testing\n---\n\nContent';
    const fm = extractFrontmatter(content);
    expect(fm).not.toBeNull();
    expect(fm!.tags).toEqual(['javascript', 'typescript', 'testing']);
  });
});

describe('hasFrontmatter', () => {
  it('returns true when content has frontmatter', () => {
    const content = '---\ntags: [test]\n---\n\nContent';
    expect(hasFrontmatter(content)).toBe(true);
  });

  it('returns false when content has no frontmatter', () => {
    const content = '# Just content';
    expect(hasFrontmatter(content)).toBe(false);
  });

  it('returns false for -- (not triple dash) prefix', () => {
    const content = '--not-frontmatter\n---\n\nContent';
    expect(hasFrontmatter(content)).toBe(false);
  });

  it('returns false for empty string', () => {
    expect(hasFrontmatter('')).toBe(false);
  });
});