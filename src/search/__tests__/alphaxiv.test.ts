import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AlphaXivClient } from '../alphaxiv';

const mockSearchResults = [
  {
    link: '/abs/1706.03762',
    paperId: '1706.03762',
    title: '[1706.03762] Attention Is All You Need - arXiv',
    snippet: 'We propose a new simple network architecture, the Transformer...',
  },
  {
    link: '/abs/2005.00928',
    paperId: '2005.00928',
    title: '[2005.00928] Quantifying Attention Flow in Transformers - arXiv',
    snippet: 'We propose two methods for approximating the attention to input tokens...',
  },
];

const mockPaperDetail = {
  paper: {
    paper_version: {
      title: 'Attention Is All You Need',
      abstract: 'The dominant sequence transduction models are based on complex recurrent...',
      publication_date: 'Wed Aug 02 2023 07:41:18 GMT+0000 (Coordinated Universal Time)',
      universal_paper_id: '1706.03762',
    },
  },
  paper_group: {
    authors: [
      { full_name: 'Ashish Vaswani' },
      { full_name: 'Noam Shazeer' },
      { full_name: 'Niki Parmar' },
    ],
  },
};

describe('AlphaXivClient', () => {
  let client: AlphaXivClient;

  beforeEach(() => {
    client = new AlphaXivClient('https://api.alphaxiv.org');
    vi.spyOn(globalThis, 'fetch').mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('searchPapers returns parsed papers', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => mockSearchResults,
    } as Response);

    const papers = await client.searchPapers('attention');

    expect(papers).toHaveLength(2);
    expect(papers[0].title).toBe('[1706.03762] Attention Is All You Need - arXiv');
    expect(papers[0].arxivId).toBe('1706.03762');
    expect(papers[0].url).toBe('https://arxiv.org/abs/1706.03762');
    expect(papers[0].source).toBe('alphaxiv');
    expect(papers[0].abstract).toBe('We propose a new simple network architecture, the Transformer...');
  });

  it('getPaper returns paper metadata', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => mockPaperDetail,
    } as Response);

    const paper = await client.getPaper('1706.03762');

    expect(paper.title).toBe('Attention Is All You Need');
    expect(paper.authors).toEqual(['Ashish Vaswani', 'Noam Shazeer', 'Niki Parmar']);
    expect(paper.arxivId).toBe('1706.03762');
    expect(paper.publishedDate).toBe('Wed Aug 02 2023 07:41:18 GMT+0000 (Coordinated Universal Time)');
    expect(paper.source).toBe('alphaxiv');
  });

  it('empty query returns empty array', async () => {
    const papers = await client.searchPapers('');
    expect(papers).toEqual([]);

    const papers2 = await client.searchPapers('   ');
    expect(papers2).toEqual([]);
  });

  it('network error handled gracefully', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error',
    } as Response);

    await expect(client.searchPapers('attention')).rejects.toThrow(
      'alphaXiv search failed: 500 Internal Server Error',
    );
  });

  it('response parsing handles missing authors in getPaper', async () => {
    const mockNoAuthors = {
      paper: {
        paper_version: {
          title: 'Test Paper',
          abstract: 'Test abstract',
          publication_date: '2026-01-01',
          universal_paper_id: '1234.56789',
        },
      },
      paper_group: {},
    };

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => mockNoAuthors,
    } as Response);

    const paper = await client.getPaper('1234.56789');
    expect(paper.authors).toEqual([]);
    expect(paper.title).toBe('Test Paper');
  });

  it('searchPapers respects maxResults parameter', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => mockSearchResults,
    } as Response);

    const papers = await client.searchPapers('attention', 1);
    expect(papers).toHaveLength(1);
    expect(papers[0].arxivId).toBe('1706.03762');
  });
});
