import { ErrorHandler } from '../utils/errorHandler';

export interface AlphaXivPaper {
  title: string;
  authors: string[];
  abstract: string;
  arxivId: string;
  url: string;
  publishedDate?: string;
  source: 'alphaxiv';
}

interface AlphaXivSearchResult {
  link: string;
  paperId: string;
  title: string;
  snippet: string;
}

interface AlphaXivPaperDetailResponse {
  paper: {
    paper_version: {
      title: string;
      abstract: string;
      publication_date: string;
      universal_paper_id: string;
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
  paper_group: {
    authors?: Array<{
      full_name: string;
      [key: string]: unknown;
    }>;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export class AlphaXivClient {
  private baseUrl: string;

  constructor(baseUrl?: string) {
    this.baseUrl = baseUrl ?? 'https://api.alphaxiv.org';
  }

  async searchPapers(query: string, maxResults?: number): Promise<AlphaXivPaper[]> {
    if (!query || query.trim().length === 0) {
      return [];
    }

    const url = new URL(`${this.baseUrl}/search/v2/paper/fast`);
    url.searchParams.set('q', query);
    url.searchParams.set('includePrivate', 'false');

    let response: Response;
    try {
      response = await fetch(url.toString());
      if (!response.ok) {
        const err = new Error(`alphaXiv search failed: ${response.status} ${response.statusText}`);
        ErrorHandler.logError(ErrorHandler.handle(err));
        throw err;
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('alphaXiv search failed:')) {
        throw err;
      }
      const handled = ErrorHandler.handle(err);
      ErrorHandler.logError(handled);
      throw new Error(`alphaXiv search failed: ${handled.detail}`);
    }

    const results = (await response.json()) as AlphaXivSearchResult[];
    const papers = results.map((r) => ({
      title: r.title,
      authors: [],
      abstract: r.snippet,
      arxivId: r.paperId,
      url: `https://arxiv.org/abs/${r.paperId}`,
      source: 'alphaxiv' as const,
    }));

    if (maxResults && maxResults > 0) {
      return papers.slice(0, maxResults);
    }
    return papers;
  }

  async getPaper(arxivId: string): Promise<AlphaXivPaper> {
    const url = `${this.baseUrl}/papers/v3/legacy/${arxivId}`;
    let response: Response;
    try {
      response = await fetch(url);
      if (!response.ok) {
        const err = new Error(`alphaXiv getPaper failed: ${response.status} ${response.statusText}`);
        ErrorHandler.logError(ErrorHandler.handle(err));
        throw err;
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('alphaXiv getPaper failed:')) {
        throw err;
      }
      const handled = ErrorHandler.handle(err);
      ErrorHandler.logError(handled);
      throw new Error(`alphaXiv getPaper failed: ${handled.detail}`);
    }

    const data = (await response.json()) as AlphaXivPaperDetailResponse;
    const version = data.paper.paper_version;
    const authors = data.paper_group?.authors?.map((a) => a.full_name) ?? [];

    return {
      title: version.title,
      authors,
      abstract: version.abstract,
      arxivId: version.universal_paper_id,
      url: `https://arxiv.org/abs/${version.universal_paper_id}`,
      publishedDate: version.publication_date,
      source: 'alphaxiv',
    };
  }
}
