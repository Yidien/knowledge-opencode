import { describe, it, expect, beforeEach, vi } from 'vitest';
import { MetasoClient, MetasoError } from '../metaso';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const API_KEY = 'mk-test-key-12345';

const mockWebpageResponse = {
  credits: 4800,
  total: 42,
  webpages: [
    {
      title: 'TypeScript Handbook',
      link: 'https://www.typescriptlang.org/docs/handbook/',
      snippet: 'The TypeScript Handbook is a comprehensive guide...',
      score: 'high',
      date: '2026-01-15',
    },
    {
      title: 'TypeScript Deep Dive',
      link: 'https://basarat.gitbook.io/typescript/',
      snippet: 'A detailed guide to TypeScript...',
      score: 'medium',
      date: '2025-11-20',
    },
  ],
};

const mockScholarResponse = {
  credits: 4750,
  total: 15,
  webpages: [
    {
      title: 'A Survey of Knowledge Graphs',
      link: 'https://example.com/kg-survey',
      snippet: 'This paper surveys the landscape of knowledge graphs...',
      score: 'high',
      date: '2024-03-10',
    },
  ],
};

const emptyResponse = { credits: 5000, total: 0, webpages: [] };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function mockFetch(status: number, body: unknown): void {
  vi.mocked(global.fetch).mockResolvedValueOnce({
    ok: status >= 200 && status < 300,
    status,
    json: vi.fn().mockResolvedValue(body),
  } as any);
}

function mockNetworkError(): void {
  vi.mocked(global.fetch).mockRejectedValueOnce(new Error('connect ECONNREFUSED'));
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.restoreAllMocks();
  global.fetch = vi.fn();
});

describe('MetasoClient', () => {
  describe('search (webpage)', () => {
    it('1. search webpage returns results with correct mapping', async () => {
      mockFetch(200, mockWebpageResponse);
      const client = new MetasoClient(API_KEY);

      const res = await client.search({ query: 'typescript', scope: 'webpage' });

      expect(res.results).toHaveLength(2);
      expect(res.total).toBe(42);
      expect(res.credits).toBe(4800);

      const first = res.results[0];
      expect(first.title).toBe('TypeScript Handbook');
      expect(first.snippet).toBe('The TypeScript Handbook is a comprehensive guide...');
      expect(first.url).toBe('https://www.typescriptlang.org/docs/handbook/');
      expect(first.source).toBe('metaso');
      expect(first.scope).toBe('webpage');
      expect(first.score).toBe('high');
      expect(first.date).toBe('2026-01-15');

      // Verify fetch was called correctly
      expect(global.fetch).toHaveBeenCalledTimes(1);
      const callArgs = vi.mocked(global.fetch).mock.calls[0];
      expect(callArgs[0]).toBe('https://metaso.cn/api/v1/search');
      expect(callArgs[1]?.method).toBe('POST');
      expect((callArgs[1] as any)?.headers?.Authorization).toBe('Bearer mk-test-key-12345');

      const body = JSON.parse((callArgs[1] as any)?.body);
      expect(body.q).toBe('typescript');
      expect(body.scope).toBe('webpage');
      expect(body.includeSummary).toBe(true);
      expect(body.concise).toBe(true);
    });
  });

  describe('search (scholar)', () => {
    it('2. search scholar returns results', async () => {
      mockFetch(200, mockScholarResponse);
      const client = new MetasoClient(API_KEY);

      const res = await client.search({ query: 'knowledge graph', scope: 'scholar' });

      expect(res.results).toHaveLength(1);
      expect(res.total).toBe(15);
      expect(res.results[0].scope).toBe('scholar');
      expect(res.results[0].title).toBe('A Survey of Knowledge Graphs');
    });
  });

  describe('quota tracking', () => {
    it('3. quota tracking updates correctly after each search', async () => {
      mockFetch(200, mockWebpageResponse); // credits: 4800
      const client = new MetasoClient(API_KEY);

      expect(client.getRemainingCredits()).toBe(0);
      expect(client.isQuotaExhausted()).toBe(false);

      await client.search({ query: 'typescript' });

      expect(client.getRemainingCredits()).toBe(4800);
      expect(client.isQuotaExhausted()).toBe(false);
    });

    it('4. quota exhausted when credits reach 0', async () => {
      mockFetch(200, { credits: 0, total: 0, webpages: [] });
      const client = new MetasoClient(API_KEY);

      await client.search({ query: 'test' });

      expect(client.getRemainingCredits()).toBe(0);
      expect(client.isQuotaExhausted()).toBe(true);
    });
  });

  describe('error handling', () => {
    it('5. auth error (401) throws AUTH_ERROR', async () => {
      mockFetch(401, {});
      const client = new MetasoClient(API_KEY);

      const promise = client.search({ query: 'test' });
      await expect(promise).rejects.toThrow(MetasoError);
      await expect(promise).rejects.toMatchObject({
        type: 'AUTH_ERROR',
      });
    });

    it('6. server error (5xx) throws SERVER_ERROR', async () => {
      mockFetch(502, {});
      const client = new MetasoClient(API_KEY);

      await expect(client.search({ query: 'test' })).rejects.toMatchObject({
        type: 'SERVER_ERROR',
      });
    });

    it('6b. payment required (402) throws QUOTA_EXHAUSTED', async () => {
      mockFetch(402, {});
      const client = new MetasoClient(API_KEY);

      await expect(client.search({ query: 'test' })).rejects.toMatchObject({
        type: 'QUOTA_EXHAUSTED',
      });
      expect(client.isQuotaExhausted()).toBe(true);
    });

    it('6c. network error throws NETWORK_ERROR', async () => {
      mockNetworkError();
      const client = new MetasoClient(API_KEY);

      await expect(client.search({ query: 'test' })).rejects.toMatchObject({
        type: 'NETWORK_ERROR',
      });
    });
  });

  describe('edge cases', () => {
    it('7. empty search results handled gracefully', async () => {
      mockFetch(200, emptyResponse);
      const client = new MetasoClient(API_KEY);

      const res = await client.search({ query: 'nonexistent' });

      expect(res.results).toHaveLength(0);
      expect(res.total).toBe(0);
      expect(res.credits).toBe(5000);
    });

    it('7b. defaults: scope is webpage, size is 10', async () => {
      mockFetch(200, mockWebpageResponse);
      const client = new MetasoClient(API_KEY);

      await client.search({ query: 'test' });

      const body = JSON.parse((vi.mocked(global.fetch).mock.calls[0][1] as any).body);
      expect(body.scope).toBe('webpage');
      expect(body.size).toBe(10);
    });

    it('7c. size is capped at 100', async () => {
      mockFetch(200, mockWebpageResponse);
      const client = new MetasoClient(API_KEY);

      await client.search({ query: 'test', size: 999 });

      const body = JSON.parse((vi.mocked(global.fetch).mock.calls[0][1] as any).body);
      expect(body.size).toBe(100);
    });
  });

  // -----------------------------------------------------------------------
  // Integration test (only when METASO_API_KEY env var is set)
  // -----------------------------------------------------------------------

  describe('integration', () => {
    it('8. (integration) real API call returns typed results', async () => {
      const envKey = process.env.METASO_API_KEY;
      if (!envKey) {
        console.warn('SKIP: METASO_API_KEY not set');
        return;
      }

      const client = new MetasoClient(envKey);
      const res = await client.search({ query: 'typescript', scope: 'webpage', size: 3 });

      expect(res.results.length).toBeGreaterThan(0);
      expect(res.credits).toBeGreaterThan(0);
      expect(res.total).toBeGreaterThan(0);

      for (const r of res.results) {
        expect(r.source).toBe('metaso');
        expect(r.scope).toBe('webpage');
        expect(typeof r.title).toBe('string');
        expect(typeof r.url).toBe('string');
      }
    });
  });
});