import { describe, it, expect } from 'vitest';
import type { SearchResult, SearchQuery } from '../search';

describe('SearchResult type', () => {
  it('should create a valid SearchResult object', () => {
    const result: SearchResult = {
      source: 'metaso',
      title: 'Test Result',
      snippet: 'A snippet',
      url: 'https://example.com',
      metadata: { relevance: 0.9 },
      date: '2026-01-01',
    };

    expect(result.source).toBe('metaso');
    expect(result.title).toBe('Test Result');
    expect(result.metadata.relevance).toBe(0.9);
  });

  it('should allow optional date to be omitted', () => {
    const result: SearchResult = {
      source: 'arxiv',
      title: 'Paper',
      snippet: 'Abstract...',
      url: 'https://arxiv.org/abs/1234',
      metadata: {},
    };

    expect(result.date).toBeUndefined();
  });
});

describe('SearchQuery type', () => {
  it('should create a minimal SearchQuery', () => {
    const query: SearchQuery = { query: 'typescript' };
    expect(query.query).toBe('typescript');
    expect(query.scope).toBeUndefined();
    expect(query.maxResults).toBeUndefined();
  });

  it('should create a SearchQuery with all fields', () => {
    const query: SearchQuery = {
      query: 'knowledge graph',
      scope: 'scholar',
      maxResults: 20,
    };
    expect(query.scope).toBe('scholar');
    expect(query.maxResults).toBe(20);
  });
});