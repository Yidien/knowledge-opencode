/**
 * Centralized error handler for Knowledge+OpenCode.
 *
 * Maps all error types (API, file system, network, auth, quota, unknown)
 * to a structured AppError with:
 *  - userMessage: Chinese text shown to the user (VS Code notifications / webview)
 *  - detail: English text logged to the developer console
 *  - retryable: whether the operation can be retried
 *
 * Usage:
 *   try {
 *     await someApiCall();
 *   } catch (err) {
 *     const appErr = ErrorHandler.handle(err);
 *     ErrorHandler.logError(appErr);
 *     ErrorHandler.showUserMessage(appErr);
 *   }
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ErrorCategory =
  | 'API_ERROR'
  | 'FILE_SYSTEM'
  | 'NETWORK'
  | 'QUOTA'
  | 'AUTH'
  | 'UNKNOWN';

export interface AppError {
  category: ErrorCategory;
  userMessage: string;  // Chinese message for users
  detail: string;       // English detail for console
  retryable: boolean;
}

// ---------------------------------------------------------------------------
// User-facing messages (Chinese)
// ---------------------------------------------------------------------------

const USER_MESSAGES: Record<ErrorCategory, string> = {
  API_ERROR:    '搜索服务暂不可用，请稍后重试',
  FILE_SYSTEM:  '文件读取失败',
  NETWORK:      '网络连接失败，请检查网络',
  QUOTA:        'API额度已用完，请充值后使用',
  AUTH:         'API密钥未配置，请在设置中配置',
  UNKNOWN:      '发生未知错误，请查看控制台了解详情',
};

// ---------------------------------------------------------------------------
// Error classifiers
// ---------------------------------------------------------------------------

const API_URL_PATTERNS = [
  'arxiv.org',
  'alphaxiv.org',
  'metaso.cn',
  'localhost:4096',
];

/**
 * Best-effort classification of an unknown error into an ErrorCategory.
 */
function classifyError(error: unknown): ErrorCategory {
  if (!error) return 'UNKNOWN';

  const msg = String(error);
  const lower = msg.toLowerCase();

  // Auth
  if (
    lower.includes('auth') ||
    lower.includes('401') ||
    lower.includes('api key') ||
    lower.includes('unauthorized') ||
    lower.includes('未授权')
  ) {
    return 'AUTH';
  }

  // Quota
  if (
    lower.includes('quota') ||
    lower.includes('credits') ||
    lower.includes('402') ||
    lower.includes('rate limit') ||
    lower.includes('额度')
  ) {
    return 'QUOTA';
  }

  // Network
  if (
    lower.includes('network') ||
    lower.includes('econnrefused') ||
    lower.includes('enotfound') ||
    lower.includes('etimedout') ||
    lower.includes('fetch failed') ||
    lower.includes('网络')
  ) {
    return 'NETWORK';
  }

  // File system
  if (
    lower.includes('enoent') ||
    lower.includes('eacces') ||
    lower.includes('eperm') ||
    lower.includes('readdir') ||
    lower.includes('readfile') ||
    lower.includes('writefile') ||
    lower.includes('文件')
  ) {
    return 'FILE_SYSTEM';
  }

  // API errors
  if (
    lower.includes('500') ||
    lower.includes('502') ||
    lower.includes('503') ||
    lower.includes('server error') ||
    lower.includes('服务')
  ) {
    return 'API_ERROR';
  }

  // Check if any API URL pattern appears in the error
  if (error instanceof TypeError && API_URL_PATTERNS.some(p => msg.includes(p))) {
    return 'API_ERROR';
  }

  return 'UNKNOWN';
}

/**
 * Determine whether an error is retryable based on category and specifics.
 */
function isRetryable(category: ErrorCategory, error: unknown): boolean {
  if (category === 'NETWORK' || category === 'API_ERROR') return true;
  if (category === 'QUOTA') return false;
  if (category === 'AUTH') return false;
  if (category === 'FILE_SYSTEM') return false;
  if (category === 'UNKNOWN') return false;
  return false;
}

// ---------------------------------------------------------------------------
// ErrorHandler
// ---------------------------------------------------------------------------

export class ErrorHandler {
  /**
   * Classify any thrown/returned error into a structured AppError.
   */
  static handle(error: unknown): AppError {
    const category = classifyError(error);
    const userMessage = USER_MESSAGES[category];
    const detail = error instanceof Error
      ? error.message
      : String(error);
    const retryable = isRetryable(category, error);

    return { category, userMessage, detail, retryable };
  }

  /**
   * Show a VS Code information/warning/error message to the user
   * using the Chinese userMessage.
   */
  static showUserMessage(error: AppError): void {
    try {
      // Dynamic import to avoid crashing in non-VS Code environments (tests)
      const vscode = require('vscode');
      if (error.retryable) {
        vscode.window.showWarningMessage(error.userMessage);
      } else {
        vscode.window.showErrorMessage(error.userMessage);
      }
    } catch {
      // Not running in VS Code — fall back to console
      console.warn(`[ErrorHandler] ${error.userMessage}`);
    }
  }

  /**
   * Log the structured error to the developer console (English detail).
   */
  static logError(error: AppError): void {
    console.error(
      `[${error.category}] ${error.detail} (retryable=${error.retryable})`,
    );
  }
}