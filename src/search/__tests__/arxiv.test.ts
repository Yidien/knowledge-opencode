import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ArxivClient } from '../arxiv';

const mockAtomXml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:opensearch="http://a9.com/-/spec/opensearch/1.1/" xmlns:arxiv="http://arxiv.org/schemas/atom" xmlns="http://www.w3.org/2005/Atom">
  <entry>
    <id>http://arxiv.org/abs/1706.03762v3</id>
    <title>Attention Is All You Need</title>
    <updated>2023-08-02T07:41:18Z</updated>
    <link href="https://arxiv.org/abs/1706.03762v3" rel="alternate" type="text/html"/>
    <summary>The dominant sequence transduction models are based on complex recurrent or convolutional neural networks.</summary>
    <published>2017-06-12T07:41:18Z</published>
    <arxiv:primary_category term="cs.CL"/>
    <author>
      <name>Ashish Vaswani</name>
    </author>
    <author>
      <name>Noam Shazeer</name>
    </author>
    <author>
      <name>Niki Parmar</name>
    </author>
  </entry>
  <entry>
    <id>http://arxiv.org/abs/2005.00928v3</id>
    <title>Quantifying Attention Flow in Transformers</title>
    <updated>2020-05-04T12:34:56Z</updated>
    <link href="https://arxiv.org/abs/2005.00928v3" rel="alternate" type="text/html"/>
    <summary>We propose two methods for approximating the attention to input tokens.</summary>
    <published>2020-05-02T10:00:00Z</published>
    <arxiv:primary_category term="cs.LG"/>
    <author>
      <name>Samira Abnar</name>
    </author>
    <author>
      <name>Willem Zuidema</name>
    </author>
  </entry>
</feed>`;

const mockEmptyXml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:opensearch="http://a9.com/-/spec/opensearch/1.1/" xmlns:arxiv="http://arxiv.org/schemas/atom" xmlns="http://www.w3.org/2005/Atom">
  <title>arXiv Query: search_query=all:nonexistent</title>
  <updated>2026-06-08T00:00:00Z</updated>
  <opensearch:totalResults>0</opensearch:totalResults>
  <opensearch:startIndex>0</opensearch:startIndex>
  <opensearch:itemsPerPage>10</opensearch:itemsPerPage>
</feed>`;

describe('ArxivClient', () => {
  let client: ArxivClient;

  beforeEach(() => {
    client = new ArxivClient();
    vi.spyOn(globalThis, 'fetch').mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('searchPapers returns parsed papers from Atom XML', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      text: async () => mockAtomXml,
    } as Response);

    const papers = await client.searchPapers('attention');

    expect(papers).toHaveLength(2);
    expect(papers[0].title).toBe('Attention Is All You Need');
    expect(papers[0].authors).toEqual(['Ashish Vaswani', 'Noam Shazeer', 'Niki Parmar']);
    expect(papers[0].arxivId).toBe('1706.03762v3');
    expect(papers[0].url).toBe('https://arxiv.org/abs/1706.03762v3');
    expect(papers[0].publishedDate).toBe('2017-06-12T07:41:18Z');
    expect(papers[0].updatedDate).toBe('2023-08-02T07:41:18Z');
    expect(papers[0].source).toBe('arxiv');
    expect(papers[0].abstract).toBe(
      'The dominant sequence transduction models are based on complex recurrent or convolutional neural networks.',
    );
  });

  it('empty query returns empty array', async () => {
    const papers = await client.searchPapers('');
    expect(papers).toEqual([]);

    const papers2 = await client.searchPapers('   ');
    expect(papers2).toEqual([]);
  });

  it('rate limit: blocks 2nd+ calls within 3 seconds', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      text: async () => mockAtomXml,
    } as Response);

    // Make first request — this will execute immediately (no prior request)
    const t1start = Date.now();
    const res1 = await client.searchPapers('attention');
    const t1end = Date.now();
    expect(res1).toHaveLength(2);
    const firstDuration = t1end - t1start;

    // Second request made immediately after — must wait for rate limit
    const t2start = Date.now();
    const res2 = await client.searchPapers('machine learning');
    const t2end = Date.now();
    expect(res2).toHaveLength(2);
    const secondDelay = t2end - t2start;

    // The second request should have been delayed by rate limiting (~3s)
    expect(secondDelay).toBeGreaterThanOrEqual(2500);
  }, 15000);

  it('queue sequential: 3 rapid calls are spaced ~3s apart', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      text: async () => mockAtomXml,
    } as Response);

    const timestamps: number[] = [];

    // Make 3 rapid requests — measure when each completes
    const [t1, t2, t3] = await Promise.all([
      client.searchPapers('a').then(() => Date.now()),
      client.searchPapers('b').then(() => Date.now()),
      client.searchPapers('c').then(() => Date.now()),
    ]);

    timestamps.push(t1, t2, t3);
    expect(timestamps).toHaveLength(3);
    // Each call should have been at least 2500ms apart
    expect(t2 - t1).toBeGreaterThanOrEqual(2500);
    expect(t3 - t2).toBeGreaterThanOrEqual(2500);
  }, 20000);

  it('network error handled gracefully', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 503,
      statusText: 'Service Unavailable',
    } as Response);

    await expect(client.searchPapers('attention')).rejects.toThrow(
      'arXiv search failed: 503 Service Unavailable',
    );
  });

  it('empty results handled gracefully', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      text: async () => mockEmptyXml,
    } as Response);

    const papers = await client.searchPapers('nonexistent12345xyz');
    expect(papers).toEqual([]);
  });
});
