import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'fs';
import * as path from 'path';
import * as os from 'os';
import { save, slugify, buildFrontmatter, buildNoteBody } from '../searchToKB';
import type { SearchResult } from '../../types/search';

function makeResult(overrides: Partial<SearchResult> = {}): SearchResult {
  return {
    source: 'metaso',
    title: 'Understanding TypeScript Generics',
    snippet: 'TypeScript generics enable type-safe abstractions...',
    url: 'https://example.com/typescript-generics',
    metadata: {},
    ...overrides
  };
}

const QUERY = 'typescript generics tutorial';

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'searchToKB-test-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('slugify', () => {
  it('converts title to lowercase hyphenated slug', () => {
    expect(slugify('Hello World')).toBe('hello-world');
  });

  it('removes special characters', () => {
    expect(slugify('Test: @#$%^&*() Slug!')).toBe('test-slug');
  });

  it('collapses multiple hyphens', () => {
    expect(slugify('Foo   Bar---Baz')).toBe('foo-bar-baz');
  });

  it('returns untitled for empty or whitespace-only string', () => {
    expect(slugify('')).toBe('untitled');
    expect(slugify('   ')).toBe('untitled');
    expect(slugify('@#$%')).toBe('untitled');
  });

  it('strips leading and trailing hyphens', () => {
    expect(slugify('  leading space  ')).toBe('leading-space');
    expect(slugify('!!!exciting!!!')).toBe('exciting');
  });

  it('preserves Chinese characters', () => {
    expect(slugify('你好 World')).toBe('你好-world');
  });
});

describe('buildFrontmatter', () => {
  it('includes source, url, savedAt, tags, and query', () => {
    const result = makeResult();
    const fm = buildFrontmatter(result, QUERY, '2024-06-01T00:00:00.000Z');
    expect(fm).toContain('source: metaso');
    expect(fm).toContain('url: https://example.com/typescript-generics');
    expect(fm).toContain('savedAt: 2024-06-01T00:00:00.000Z');
    expect(fm).toContain('tags: [research-note]');
    expect(fm).toContain('query: typescript generics tutorial');
  });

  it('includes date field when result has a date', () => {
    const result = makeResult({ date: '2024-05-15' });
    const fm = buildFrontmatter(result, QUERY, '2024-06-01T00:00:00.000Z');
    expect(fm).toContain('date: 2024-05-15');
  });

  it('starts and ends with --- markers', () => {
    const result = makeResult();
    const fm = buildFrontmatter(result, QUERY, '2024-06-01T00:00:00.000Z');
    expect(fm.startsWith('---\n')).toBe(true);
    expect(fm.endsWith('---\n\n')).toBe(true);
  });
});

describe('buildNoteBody', () => {
  it('formats title, snippet, and source link', () => {
    const result = makeResult();
    const body = buildNoteBody(result);
    expect(body).toContain('# Understanding TypeScript Generics');
    expect(body).toContain('TypeScript generics enable type-safe abstractions...');
    expect(body).toContain('[metaso](https://example.com/typescript-generics)');
  });
});

describe('save', () => {
  it('creates note in research/ subdirectory with full content', async () => {
    const result = makeResult();
    const saved = await save(result, QUERY, tmpDir);

    expect(saved.success).toBe(true);
    expect(saved.path).toContain(path.join('research', 'understanding-typescript-generics.md'));

    const content = await fs.readFile(saved.path, 'utf-8');
    expect(content).toContain('source: metaso');
    expect(content).toContain('url: https://example.com/typescript-generics');
    expect(content).toContain('tags: [research-note]');
    expect(content).toContain('query: typescript generics tutorial');
    expect(content).toContain('savedAt:');
    expect(content).toContain('# Understanding TypeScript Generics');
    expect(content).toContain('**Source**: [metaso](https://example.com/typescript-generics)');
  });

  it('creates note with tags in frontmatter', async () => {
    const result = makeResult();
    const saved = await save(result, QUERY, tmpDir);

    const content = await fs.readFile(saved.path, 'utf-8');
    expect(content).toMatch(/^---\n/);
    expect(content).toContain('tags: [research-note]');
  });

  it('saves note in research/ subdirectory', async () => {
    const result = makeResult();
    const saved = await save(result, QUERY, tmpDir);

    const researchDir = path.join(tmpDir, 'research');
    expect(saved.path.startsWith(researchDir)).toBe(true);

    const dirExists = await fs.stat(researchDir).then(s => s.isDirectory()).catch(() => false);
    expect(dirExists).toBe(true);
  });

  it('detects duplicate URL and returns conflict', async () => {
    const result = makeResult();

    // First save should succeed
    const first = await save(result, QUERY, tmpDir);
    expect(first.success).toBe(true);

    // Second save with same URL should conflict
    const second = await save(result, QUERY, tmpDir);
    expect(second.success).toBe(false);
    expect(second.conflict).toBe(true);
    expect(second.existingPath).toBe(first.path);
  });

  it('does not conflict for different URLs', async () => {
    const r1 = makeResult({ url: 'https://example.com/a' });
    const r2 = makeResult({ url: 'https://example.com/b', title: 'Different Note' });

    const first = await save(r1, QUERY, tmpDir);
    const second = await save(r2, QUERY, tmpDir);

    expect(first.success).toBe(true);
    expect(second.success).toBe(true);
  });

  it('uses query for filename when title is empty', async () => {
    const result = makeResult({ title: '' });
    const saved = await save(result, QUERY, tmpDir);

    expect(saved.path).toContain('typescript-generics-tutorial');
    expect(saved.success).toBe(true);
  });

  it('handles results from different sources', async () => {
    const result = makeResult({ source: 'arxiv', url: 'https://arxiv.org/abs/1234.5678' });
    const saved = await save(result, QUERY, tmpDir);

    const content = await fs.readFile(saved.path, 'utf-8');
    expect(content).toContain('source: arxiv');
  });
});
