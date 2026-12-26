import { parseStringPromise } from 'xml2js';
import { ErrorHandler } from '../utils/errorHandler';

export interface ArxivPaper {
  title: string;
  authors: string[];
  abstract: string;
  arxivId: string;
  url: string;
  publishedDate: string;
  updatedDate: string;
  source: 'arxiv';
}

interface ArxivAtomAuthor {
  name: string | string[];
}

interface ArxivAtomLink {
  $: {
    href: string;
    rel?: string;
    type?: string;
    title?: string;
  };
}

interface ArxivAtomEntry {
  id: string | string[];
  title: string | string[];
  summary: string | string[];
  published: string | string[];
  updated: string | string[];
  author?: ArxivAtomAuthor | ArxivAtomAuthor[];
  link?: ArxivAtomLink | ArxivAtomLink[];
  'arxiv:primary_category'?: Array<{
    $: { term: string };
  }>;
  category?: Array<{
    $: { term: string; scheme: string };
  }>;
}

interface ArxivAtomFeed {
  feed: {
    entry?: ArxivAtomEntry | ArxivAtomEntry[];
    'opensearch:totalResults'?: string | string[];
    [key: string]: unknown;
  };
}

function extractArxivId(id: string): string {
  // id looks like: http://arxiv.org/abs/2201.00978v1
  const match = id.match(/\/abs\/(.+)/);
  return match ? match[1] : id;
}

function parseEntry(entry: ArxivAtomEntry): ArxivPaper {
  const id = Array.isArray(entry.id) ? entry.id[0] : entry.id;
  const title = Array.isArray(entry.title) ? entry.title[0] : entry.title;
  const summary = Array.isArray(entry.summary) ? entry.summary[0] : entry.summary;
  const published = Array.isArray(entry.published) ? entry.published[0] : entry.published;
  const updated = Array.isArray(entry.updated) ? entry.updated[0] : entry.updated;

  // Authors can be a single object or array
  let authorNames: string[] = [];
  if (entry.author) {
    const authors = Array.isArray(entry.author) ? entry.author : [entry.author];
    authorNames = authors.map((a) => {
      const name = a.name;
      return Array.isArray(name) ? name[0] : name;
    });
  }

  // Get the alternate link (HTML page)
  let url = '';
  if (entry.link) {
    const links = Array.isArray(entry.link) ? entry.link : [entry.link];
    const altLink = links.find((l) => !l.$.rel || l.$.rel === 'alternate');
    url = altLink ? altLink.$.href : links[0]?.$.href ?? '';
  }

  return {
    title: title.trim(),
    authors: authorNames,
    abstract: summary.trim(),
    arxivId: extractArxivId(id),
    url,
    publishedDate: published,
    updatedDate: updated,
    source: 'arxiv',
  };
}

export class ArxivClient {
  private lastRequestTime = 0;
  private readonly rateLimitMs = 3000; // 1 request per 3 seconds
  private requestQueue: Array<() => void> = [];
  private processingQueue = false;

  constructor() {}

  /**
   * Enforce rate limit: ensure at least 3 seconds between requests.
   * Calls are queued and executed sequentially.
   */
  private enforceRateLimit(): Promise<void> {
    return new Promise((resolve) => {
      this.requestQueue.push(resolve);
      if (!this.processingQueue) {
        this.processQueue();
      }
    });
  }

  private async processQueue(): Promise<void> {
    this.processingQueue = true;
    while (this.requestQueue.length > 0) {
      const now = Date.now();
      const elapsed = now - this.lastRequestTime;
      if (elapsed < this.rateLimitMs) {
        await new Promise((r) => setTimeout(r, this.rateLimitMs - elapsed));
      }
      this.lastRequestTime = Date.now();
      const next = this.requestQueue.shift();
      if (next) next();
    }
    this.processingQueue = false;
  }

  async searchPapers(query: string, maxResults?: number): Promise<ArxivPaper[]> {
    if (!query || query.trim().length === 0) {
      return [];
    }

    await this.enforceRateLimit();

    const params = new URLSearchParams({
      search_query: `all:${query}`,
      start: '0',
      max_results: String(maxResults && maxResults > 0 ? maxResults : 10),
      sortBy: 'relevance',
    });

    const url = `http://export.arxiv.org/api/query?${params.toString()}`;
    let response: Response;
    try {
      response = await fetch(url);
      if (!response.ok) {
        const err = new Error(`arXiv search failed: ${response.status} ${response.statusText}`);
        ErrorHandler.logError(ErrorHandler.handle(err));
        throw err;
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('arXiv search failed:')) {
        throw err;
      }
      const handled = ErrorHandler.handle(err);
      ErrorHandler.logError(handled);
      throw new Error(`arXiv search failed: ${handled.userMessage}`);
    }

    const xml = await response.text();
    const parsed: ArxivAtomFeed = await parseStringPromise(xml, {
      explicitArray: false,
      ignoreAttrs: false,
    });

    const entries = parsed.feed.entry;
    if (!entries) {
      return [];
    }

    const entryList = Array.isArray(entries) ? entries : [entries];
    return entryList.map(parseEntry);
  }
}
