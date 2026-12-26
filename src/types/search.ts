/**
 * SearchResult: a single result from an external search source.
 */
export interface SearchResult {
  source: 'metaso' | 'alphaxiv' | 'arxiv';
  title: string;
  snippet: string;
  url: string;
  metadata: Record<string, any>;
  date?: string;
}

/**
 * SearchQuery: parameters for performing a search.
 */
export interface SearchQuery {
  query: string;
  scope?: 'webpage' | 'scholar';
  maxResults?: number;
}