/**
 * 秘塔AI (Metaso) search API client.
 *
 * POST https://metaso.cn/api/v1/search
 * Auth: Authorization: Bearer {mk-xxx format key}
 */

import { ErrorHandler } from '../utils/errorHandler';

const DEFAULT_BASE_URL = 'https://metaso.cn/api/v1';
const DEFAULT_SIZE = 10;
const MAX_SIZE = 100;

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface MetasoSearchOptions {
  query: string;
  scope?: 'webpage' | 'scholar';
  size?: number;
}

export interface MetasoResult {
  title: string;
  snippet: string;
  url: string;
  source: 'metaso';
  scope: 'webpage' | 'scholar';
  score?: 'high' | 'medium' | 'low';
  date?: string;
}

export interface MetasoSearchResponse {
  results: MetasoResult[];
  credits: number;
  total: number;
}

// ---------------------------------------------------------------------------
// Error types
// ---------------------------------------------------------------------------

export type MetasoErrorType =
  | 'AUTH_ERROR'
  | 'QUOTA_EXHAUSTED'
  | 'SERVER_ERROR'
  | 'NETWORK_ERROR';

export class MetasoError extends Error {
  constructor(
    public readonly type: MetasoErrorType,
    message: string,
  ) {
    super(message);
    this.name = 'MetasoError';
  }
}

// ---------------------------------------------------------------------------
// Raw API shapes (internal)
// ---------------------------------------------------------------------------

interface RawWebpage {
  title: string;
  link: string;
  snippet: string;
  score?: string;
  date?: string;
}

interface RawSearchResponse {
  credits: number;
  total: number;
  webpages: RawWebpage[];
}

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

export class MetasoClient {
  private remainingCredits: number = 0;
  private quotaExhausted: boolean = false;

  constructor(
    private apiKey: string,
    private baseUrl: string = DEFAULT_BASE_URL,
  ) {}

  // -----------------------------------------------------------------------
  // Public API
  // -----------------------------------------------------------------------

  async search(options: MetasoSearchOptions): Promise<MetasoSearchResponse> {
    const scope = options.scope ?? 'webpage';
    const size = options.size != null ? Math.min(options.size, MAX_SIZE) : DEFAULT_SIZE;

    const url = `${this.baseUrl}/search`;

    let raw: RawSearchResponse;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          q: options.query,
          scope,
          size,
          includeSummary: true,
          concise: true,
        }),
      });

      // --- Error handling by HTTP status ---
      if (res.status === 401) {
        throw new MetasoError('AUTH_ERROR', 'Invalid or missing API key (401)');
      }

      if (res.status === 402) {
        this.quotaExhausted = true;
        this.remainingCredits = 0;
        throw new MetasoError('QUOTA_EXHAUSTED', 'API credits exhausted (402)');
      }

      if (res.status >= 500) {
        throw new MetasoError(
          'SERVER_ERROR',
          `Metaso server error (${res.status})`,
        );
      }

      if (!res.ok) {
        // Treat other 4xx as generic failures
        throw new MetasoError(
          'SERVER_ERROR',
          `Unexpected HTTP ${res.status}`,
        );
      }

      raw = (await res.json()) as RawSearchResponse;
    } catch (err) {
      // Re-throw typed errors as-is; wrap network / JSON parse errors
      if (err instanceof MetasoError) {
        ErrorHandler.logError(ErrorHandler.handle(err));
        throw err;
      }
      const handled = ErrorHandler.handle(err);
      ErrorHandler.logError(handled);
      throw new MetasoError('NETWORK_ERROR', `Network or parse error: ${(err as Error).message}`);
    }

    // --- Track quota ---
    this.remainingCredits = raw.credits;
    if (raw.credits === 0) {
      this.quotaExhausted = true;
    }

    // --- Map webpages to MetasoResult[] ---
    const results: MetasoResult[] = (raw.webpages ?? []).map((wp) => ({
      title: wp.title,
      snippet: wp.snippet,
      url: wp.link,
      source: 'metaso' as const,
      scope: scope as 'webpage' | 'scholar',
      score: this.normalizeScore(wp.score),
      date: wp.date,
    }));

    return { results, credits: raw.credits, total: raw.total };
  }

  /** Remaining API credits from the most recent response. */
  getRemainingCredits(): number {
    return this.remainingCredits;
  }

  /** Whether the quota has been exhausted (credits reached 0). */
  isQuotaExhausted(): boolean {
    return this.quotaExhausted;
  }

  // -----------------------------------------------------------------------
  // Helpers
  // -----------------------------------------------------------------------

  private normalizeScore(raw?: string): 'high' | 'medium' | 'low' | undefined {
    if (!raw) return undefined;
    const lower = raw.toLowerCase();
    if (lower === 'high' || lower === 'medium' || lower === 'low') {
      return lower;
    }
    return undefined;
  }
}