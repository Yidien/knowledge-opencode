/**
 * Search Results — Webview client script.
 *
 * Communicates with the extension host via VS Code postMessage API.
 * Message types:
 *   SEARCH_QUERY    — user initiates a search
 *   SEARCH_LOADING  — search is in progress
 *   SEARCH_RESULTS  — results returned from host
 *   SEARCH_ERROR    — error from host
 *   SAVE_TO_KB      — save a result to knowledge base
 *   OPEN_URL        — open a URL in browser
 */

// ---------------------------------------------------------------------------
// VS Code API
// ---------------------------------------------------------------------------

const vscode = acquireVsCodeApi();

// ---------------------------------------------------------------------------
// DOM references
// ---------------------------------------------------------------------------

const tabBar = document.querySelector('.tab-bar');
const tabs = document.querySelectorAll('.tab');
const searchInput = document.getElementById('search-input');
const searchBtn = document.getElementById('search-btn');
const emptyState = document.getElementById('empty-state');
const loadingState = document.getElementById('loading-state');
const errorState = document.getElementById('error-state');
const errorMessage = document.getElementById('error-message');
const retryBtn = document.getElementById('retry-btn');
const resultsList = document.getElementById('results-list');

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

/** Currently active tab source key */
let activeSource = 'all';

/** Per-tab cached results: { metaso: [...], alphaxiv: [...], arxiv: [...], all: [...] } */
const tabResults = {
  all: [],
  metaso: [],
  alphaxiv: [],
  arxiv: [],
};

/** Current loading state per source */
const tabLoading = {
  all: false,
  metaso: false,
  alphaxiv: false,
  arxiv: false,
};

/** Current error per source */
const tabError = {
  all: null,
  metaso: null,
  alphaxiv: null,
  arxiv: null,
};

/** Last query per tab */
const tabQuery = {
  all: '',
  metaso: '',
  alphaxiv: '',
  arxiv: '',
};

/** Track which results have been saved */
const savedUrls = new Set();

// ---------------------------------------------------------------------------
// Message sending
// ---------------------------------------------------------------------------

/**
 * Send a typed message to the extension host.
 */
function sendMessage(type, payload) {
  vscode.postMessage({ type, payload, id: `webview_${Date.now()}` });
}

// ---------------------------------------------------------------------------
// UI state management
// ---------------------------------------------------------------------------

/**
 * Show the appropriate state based on current tab data.
 */
function updateViewState() {
  const isLoading = tabLoading[activeSource];
  const hasError = tabError[activeSource] !== null;
  const results = tabResults[activeSource];
  const hasResults = results && results.length > 0;
  const hasQuery = tabQuery[activeSource] && tabQuery[activeSource].length > 0;

  // Hide all states first
  emptyState.classList.add('hidden');
  loadingState.classList.add('hidden');
  errorState.classList.add('hidden');
  resultsList.classList.add('hidden');

  if (isLoading) {
    loadingState.classList.remove('hidden');
  } else if (hasError) {
    errorMessage.textContent = tabError[activeSource];
    errorState.classList.remove('hidden');
  } else if (hasResults) {
    resultsList.classList.remove('hidden');
    renderResults(results);
  } else if (hasQuery) {
    // Searched but no results
    resultsList.classList.remove('hidden');
    resultsList.innerHTML = '<div class="empty-state" style="height:auto;padding:32px;"><div class="empty-icon">📭</div><div class="empty-title">No results found</div><div class="empty-subtitle">Try a different search query or source.</div></div>';
  } else {
    emptyState.classList.remove('hidden');
  }
}

/**
 * Render result cards into the results list.
 */
function renderResults(results) {
  // Build count header
  let html = '<div class="result-count">' + results.length + ' result' + (results.length !== 1 ? 's' : '') + '</div>';

  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    const isSaved = savedUrls.has(r.url);
    const snippet = escapeHtml(truncate(r.snippet || '', 200));
    const title = escapeHtml(r.title || 'Untitled');
    const sourceLabel = getSourceLabel(r.source);
    const dateStr = r.date ? formatDate(r.date) : '';
    const urlDisplay = r.url ? getDisplayUrl(r.url) : '';

    html += '<div class="result-card" data-index="' + i + '" data-url="' + escapeAttr(r.url) + '">';
    html += '  <div class="result-card-header">';
    html += '    <div class="result-title">' + title + '</div>';
    html += '  </div>';
    html += '  <div class="result-snippet">' + snippet + '</div>';
    html += '  <div class="result-meta">';
    html += '    <span class="source-badge ' + escapeHtml(r.source) + '">' + escapeHtml(sourceLabel) + '</span>';
    if (dateStr) {
      html += '    <span class="result-date">' + escapeHtml(dateStr) + '</span>';
    }
    if (urlDisplay) {
      html += '    <span class="result-url" title="' + escapeAttr(r.url) + '">' + escapeHtml(urlDisplay) + '</span>';
    }
    html += '  </div>';
    html += '  <button class="save-btn' + (isSaved ? ' saved' : '') + '" data-index="' + i + '">' + (isSaved ? '✓ Saved' : 'Save to KB') + '</button>';
    html += '</div>';
  }

  resultsList.innerHTML = html;
}

// ---------------------------------------------------------------------------
// Tab switching
// ---------------------------------------------------------------------------

/**
 * Switch to a different tab. Preserves per-tab results.
 */
function switchTab(source) {
  activeSource = source;

  // Update tab active state
  for (const tab of tabs) {
    if (tab.dataset.source === source) {
      tab.classList.add('active');
    } else {
      tab.classList.remove('active');
    }
  }

  // Update search input to show last query for this tab
  searchInput.value = tabQuery[source] || '';

  // Update view
  updateViewState();
}

// ---------------------------------------------------------------------------
// Search execution
// ---------------------------------------------------------------------------

/**
 * Execute a search with the current input.
 */
function executeSearch() {
  const query = searchInput.value.trim();
  if (!query) return;

  // Store query for this tab
  tabQuery[activeSource] = query;

  // Set loading state
  tabLoading[activeSource] = true;
  tabError[activeSource] = null;
  updateViewState();

  // Send to extension host
  sendMessage('SEARCH_QUERY', { query, source: activeSource });
}

// ---------------------------------------------------------------------------
// Event handlers
// ---------------------------------------------------------------------------

// Tab clicks
tabBar.addEventListener('click', function (e) {
  const tab = e.target.closest('.tab');
  if (!tab) return;
  switchTab(tab.dataset.source);
});

// Search button
searchBtn.addEventListener('click', executeSearch);

// Enter to search
searchInput.addEventListener('keydown', function (e) {
  if (e.key === 'Enter') {
    e.preventDefault();
    executeSearch();
  }
});

// Retry button
retryBtn.addEventListener('click', function () {
  tabError[activeSource] = null;
  executeSearch();
});

// Result card clicks (open URL) and save button
resultsList.addEventListener('click', function (e) {
  // Save button
  const saveBtn = e.target.closest('.save-btn');
  if (saveBtn) {
    e.stopPropagation();
    const index = parseInt(saveBtn.dataset.index, 10);
    const results = tabResults[activeSource];
    if (results && results[index]) {
      const r = results[index];
      if (!savedUrls.has(r.url)) {
        savedUrls.add(r.url);
        saveBtn.classList.add('saved');
        saveBtn.textContent = '✓ Saved';
        sendMessage('SAVE_TO_KB', {
          title: r.title,
          url: r.url,
          snippet: r.snippet,
          source: r.source,
        });
      }
    }
    return;
  }

  // Result card click — open URL
  const card = e.target.closest('.result-card');
  if (card) {
    const url = card.dataset.url;
    if (url) {
      sendMessage('OPEN_URL', { url });
    }
  }
});

// ---------------------------------------------------------------------------
// Message handling from extension host
// ---------------------------------------------------------------------------

window.addEventListener('message', function (event) {
  const msg = event.data;
  if (!msg || !msg.type) return;

  switch (msg.type) {
    case 'SEARCH_LOADING': {
      const source = msg.payload?.source || activeSource;
      tabLoading[source] = true;
      tabError[source] = null;
      if (source === activeSource) {
        updateViewState();
      }
      break;
    }

    case 'SEARCH_RESULTS': {
      const source = msg.payload?.source || activeSource;
      const results = msg.payload?.results || [];

      // Store results for this source
      tabResults[source] = results;
      tabLoading[source] = false;
      tabError[source] = null;

      // If "all" tab received mixed results, they're already merged
      if (source === activeSource) {
        updateViewState();
      }
      break;
    }

    case 'SEARCH_ERROR': {
      const source = msg.payload?.source || activeSource;
      const message = msg.payload?.message || 'Unknown error';

      tabLoading[source] = false;
      tabError[source] = message;

      if (source === activeSource) {
        updateViewState();
      }
      break;
    }

    case 'SAVE_TO_KB_DONE': {
      // Confirmation from host (already handled locally via savedUrls)
      break;
    }
  }
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Escape HTML special characters.
 */
function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Escape for use in HTML attributes.
 */
function escapeAttr(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Truncate text to maxLen characters.
 */
function truncate(text, maxLen) {
  if (!text) return '';
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen).replace(/\s+\S*$/, '') + '…';
}

/**
 * Get human-readable source label.
 */
function getSourceLabel(source) {
  switch (source) {
    case 'metaso': return '秘塔AI';
    case 'alphaxiv': return 'alphaXiv';
    case 'arxiv': return 'arXiv';
    default: return source;
  }
}

/**
 * Format a date string to a readable format.
 */
function formatDate(dateStr) {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  } catch {
    return dateStr;
  }
}

/**
 * Get a short display version of a URL.
 */
function getDisplayUrl(url) {
  try {
    const u = new URL(url);
    return u.hostname + (u.pathname !== '/' ? u.pathname : '');
  } catch {
    return url;
  }
}

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------

// Focus search input on load
searchInput.focus();

// Show initial empty state
updateViewState();
