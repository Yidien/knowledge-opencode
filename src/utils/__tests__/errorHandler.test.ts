import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ErrorHandler, AppError, ErrorCategory } from '../errorHandler';

describe('ErrorHandler', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  // -----------------------------------------------------------------------
  // 1. API error → correct AppError structure
  // -----------------------------------------------------------------------
  it('classifies HTTP 500 as API_ERROR with correct AppError structure', () => {
    const error = new Error('Server returned 500 Internal Server Error');
    const result = ErrorHandler.handle(error);

    expect(result).toHaveProperty('category', 'API_ERROR');
    expect(result).toHaveProperty('userMessage');
    expect(result).toHaveProperty('detail');
    expect(result).toHaveProperty('retryable');
    expect(result.category).toBe('API_ERROR');
    expect(result.detail).toBe('Server returned 500 Internal Server Error');
  });

  // -----------------------------------------------------------------------
  // 2. Auth error → Chinese user message
  // -----------------------------------------------------------------------
  it('returns Chinese auth message for 401 / auth errors', () => {
    const error = new Error('401 Unauthorized — invalid API key');
    const result = ErrorHandler.handle(error);

    expect(result.category).toBe('AUTH');
    expect(result.userMessage).toBe('API密钥未配置，请在设置中配置');
    expect(result.retryable).toBe(false);
  });

  // -----------------------------------------------------------------------
  // 3. Retryable error flagged correctly (network)
  // -----------------------------------------------------------------------
  it('flags network errors as retryable', () => {
    const error = new Error('fetch failed: ECONNREFUSED localhost:4096');
    const result = ErrorHandler.handle(error);

    expect(result.category).toBe('NETWORK');
    expect(result.retryable).toBe(true);
    expect(result.userMessage).toBe('网络连接失败，请检查网络');
  });

  // -----------------------------------------------------------------------
  // 4. Non-retryable error (auth, quota, file system)
  // -----------------------------------------------------------------------
  it('flags auth errors as non-retryable', () => {
    const error = new Error('unauthorized');
    const result = ErrorHandler.handle(error);

    expect(result.category).toBe('AUTH');
    expect(result.retryable).toBe(false);
  });

  it('flags file system errors as non-retryable', () => {
    const error = new Error('ENOENT: no such file or directory');
    const result = ErrorHandler.handle(error);

    expect(result.category).toBe('FILE_SYSTEM');
    expect(result.retryable).toBe(false);
    expect(result.userMessage).toBe('文件读取失败');
  });

  // -----------------------------------------------------------------------
  // 5. Console logging format
  // -----------------------------------------------------------------------
  it('logs errors in expected console format', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const error: AppError = {
      category: 'API_ERROR',
      userMessage: '搜索服务暂不可用，请稍后重试',
      detail: 'Server returned 502',
      retryable: true,
    };

    ErrorHandler.logError(error);

    expect(consoleSpy).toHaveBeenCalledWith(
      '[API_ERROR] Server returned 502 (retryable=true)',
    );
  });

  // -----------------------------------------------------------------------
  // 6. File system error handling
  // -----------------------------------------------------------------------
  it('classifies file read errors correctly', () => {
    const error = new Error('ENOENT: open file.md failed, errno -2');
    const result = ErrorHandler.handle(error);

    expect(result.category).toBe('FILE_SYSTEM');
    expect(result.userMessage).toBe('文件读取失败');
    expect(result.detail).toContain('file.md');
  });

  // -----------------------------------------------------------------------
  // 7. Network error handling
  // -----------------------------------------------------------------------
  it('classifies network timeout errors correctly', () => {
    const error = new Error('fetch failed: ETIMEDOUT');
    const result = ErrorHandler.handle(error);

    expect(result.category).toBe('NETWORK');
    expect(result.userMessage).toBe('网络连接失败，请检查网络');
    expect(result.retryable).toBe(true);
  });

  // -----------------------------------------------------------------------
  // 8. Unknown error fallback
  // -----------------------------------------------------------------------
  it('classifies unrecognized errors as UNKNOWN with correct fallback', () => {
    const error = new Error('Something completely unexpected happened');
    const result = ErrorHandler.handle(error);

    expect(result.category).toBe('UNKNOWN');
    expect(result.userMessage).toBe('发生未知错误，请查看控制台了解详情');
    expect(result.retryable).toBe(false);
  });

  // -----------------------------------------------------------------------
  // 9. Quota error
  // -----------------------------------------------------------------------
  it('classifies quota errors with Chinese message', () => {
    const error = new Error('402 Payment Required — quota exhausted');
    const result = ErrorHandler.handle(error);

    expect(result.category).toBe('QUOTA');
    expect(result.userMessage).toBe('API额度已用完，请充值后使用');
    expect(result.retryable).toBe(false);
  });

  // -----------------------------------------------------------------------
  // 10. Non-Error values (string, null, undefined)
  // -----------------------------------------------------------------------
  it('handles non-Error thrown values gracefully', () => {
    const result = ErrorHandler.handle('string error');

    expect(result.category).toBe('UNKNOWN');
    expect(result.detail).toBe('string error');
  });

  it('handles null thrown value gracefully', () => {
    const result = ErrorHandler.handle(null);

    expect(result.category).toBe('UNKNOWN');
  });

  // -----------------------------------------------------------------------
  // 11. showUserMessage does not throw when vscode is unavailable
  // -----------------------------------------------------------------------
  it('showUserMessage does not throw outside VS Code', () => {
    const error: AppError = {
      category: 'API_ERROR',
      userMessage: '搜索服务暂不可用，请稍后重试',
      detail: 'Server error',
      retryable: true,
    };

    expect(() => ErrorHandler.showUserMessage(error)).not.toThrow();
  });
});