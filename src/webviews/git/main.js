/**
 * Git Changelog — Webview client script.
 *
 * Communicates with the extension host via VS Code postMessage API.
 * Message types:
 *   REQUEST_COMMITS      — request commit list from host
 *   COMMITS_DATA         — commit list returned from host
 *   COMMITS_ERROR        — error loading commits
 *   REQUEST_COMMIT_DIFF  — request file diff for a specific commit
 *   COMMIT_DIFF_DATA     — file diff data returned from host
 *   COMMIT_DIFF_ERROR    — error loading file diff
 *   OPEN_DIFF            — open VS Code built-in diff editor for a file
 */

// ---------------------------------------------------------------------------
// VS Code API
// ---------------------------------------------------------------------------

const vscode = acquireVsCodeApi();

// ---------------------------------------------------------------------------
// DOM references
// ---------------------------------------------------------------------------

const emptyState = document.getElementById('empty-state');
const loadingState = document.getElementById('loading-state');
const errorState = document.getElementById('error-state');
const errorMessage = document.getElementById('error-message');
const commitList = document.getElementById('commit-list');
const refreshBtn = document.getElementById('refresh-btn');

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

/** @type {Array} Cached commit data */
let commits = [];

/** @type {Set<string>} Hashes of commits that have been expanded */
const expandedCommits = new Set();

/** @type {Object} Cached file diffs per commit hash */
const commitDiffs = {};

/** @type {boolean} Loading state */
let isLoading = true;

/** @type {string|null} Error message */
let error = null;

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
 * Show the appropriate state based on current data.
 */
function updateViewState() {
  emptyState.classList.add('hidden');
  loadingState.classList.add('hidden');
  errorState.classList.add('hidden');
  commitList.classList.add('hidden');

  if (isLoading) {
    loadingState.classList.remove('hidden');
  } else if (error) {
    errorMessage.textContent = error;
    errorState.classList.remove('hidden');
  } else if (commits.length === 0) {
    emptyState.classList.remove('hidden');
  } else {
    commitList.classList.remove('hidden');
    renderCommits();
  }
}

/**
 * Render the commit timeline.
 */
function renderCommits() {
  let html = '';

  for (let i = 0; i < commits.length; i++) {
    const c = commits[i];
    const isExpanded = expandedCommits.has(c.hash);
    const shortHash = c.hash.slice(0, 7);
    const dateStr = formatDate(c.date);
    const fileCount = c.files ? c.files.length : 0;
    const totalAdditions = c.files ? c.files.reduce(function(sum, f) { return sum + f.additions; }, 0) : 0;
    const totalDeletions = c.files ? c.files.reduce(function(sum, f) { return sum + f.deletions; }, 0) : 0;
    const message = escapeHtml(truncate(c.message, 120));
    const escapedHash = escapeAttr(c.hash);

    html += '<div class="commit-item' + (isExpanded ? ' expanded' : '') + '" data-hash="' + escapedHash + '" data-index="' + i + '">';
    html += '  <div class="commit-dot"></div>';

    // Commit header (clickable to expand)
    html += '  <div class="commit-header">';
    html += '    <span class="commit-hash">' + escapeHtml(shortHash) + '</span>';
    html += '    <span class="commit-message">' + message + '</span>';
    html += '    <span class="commit-expand"><svg viewBox="0 0 16 16" fill="none"><path d="M6 4l4 4-4 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';
    html += '  </div>';

    // Commit meta
    html += '  <div class="commit-meta">';
    html += '    <span class="commit-date">' + escapeHtml(dateStr) + '</span>';
    if (fileCount > 0) {
      html += '    <span class="commit-files-count">' + fileCount + ' file' + (fileCount !== 1 ? 's' : '') + '</span>';
      if (totalAdditions > 0 || totalDeletions > 0) {
        html += '    <span class="file-stats">';
        if (totalAdditions > 0) {
          html += '<span class="stat-add">+' + totalAdditions + '</span>';
        }
        if (totalDeletions > 0) {
          html += '<span class="stat-del">-' + totalDeletions + '</span>';
        }
        html += '</span>';
      }
    } else {
      html += '    <span class="commit-files-count">Loading...</span>';
    }
    html += '  </div>';

    // File diff list (shown when expanded)
    html += '  <div class="commit-files">';
    if (commitDiffs[c.hash]) {
      html += renderFileList(c.hash, commitDiffs[c.hash]);
    } else if (isExpanded) {
      html += '    <div class="files-loading"><div class="spinner"></div> Loading files...</div>';
      // Request diff data
      sendMessage('REQUEST_COMMIT_DIFF', { hash: c.hash });
    }
    html += '  </div>';

    html += '</div>';
  }

  commitList.innerHTML = html;
}

/**
 * Render the file list for an expanded commit.
 */
function renderFileList(hash, files) {
  if (!files || files.length === 0) {
    return '<div class="files-loading">No file changes</div>';
  }

  let html = '';
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const escapedPath = escapeAttr(f.path);
    const escapedHash = escapeAttr(hash);

    html += '<div class="file-row" data-path="' + escapedPath + '" data-hash="' + escapedHash + '">';
    html += '  <span class="file-path" title="' + escapeAttr(f.path) + '">' + escapeHtml(f.path) + '</span>';
    html += '  <span class="file-stats">';
    if (f.additions > 0) {
      html += '<span class="stat-add">+' + f.additions + '</span>';
    }
    if (f.deletions > 0) {
      html += '<span class="stat-del">-' + f.deletions + '</span>';
    }
    html += '  </span>';
    html += '  <button class="diff-btn" data-path="' + escapedPath + '" data-hash="' + escapedHash + '">Open Diff</button>';
    html += '</div>';
  }
  return html;
}

// ---------------------------------------------------------------------------
// Event handlers
// ---------------------------------------------------------------------------

// Refresh button
refreshBtn.addEventListener('click', function () {
  isLoading = true;
  error = null;
  expandedCommits.clear();
  // Clear cached diffs
  for (var key in commitDiffs) {
    delete commitDiffs[key];
  }
  updateViewState();
  sendMessage('REQUEST_COMMITS', {});
});

// Commit list clicks (delegate)
commitList.addEventListener('click', function (e) {
  // Open Diff button
  var diffBtn = e.target.closest('.diff-btn');
  if (diffBtn) {
    e.stopPropagation();
    var filePath = diffBtn.dataset.path;
    var hash = diffBtn.dataset.hash;
    if (filePath && hash) {
      sendMessage('OPEN_DIFF', { hash: hash, filePath: filePath });
    }
    return;
  }

  // Commit header click (expand/collapse)
  var commitHeader = e.target.closest('.commit-header');
  if (!commitHeader) return;

  var commitItem = commitHeader.closest('.commit-item');
  if (!commitItem) return;

  var hash = commitItem.dataset.hash;
  if (!hash) return;

  if (expandedCommits.has(hash)) {
    // Collapse
    expandedCommits.delete(hash);
    commitItem.classList.remove('expanded');
    // Hide file list
    var filesDiv = commitItem.querySelector('.commit-files');
    if (filesDiv) {
      filesDiv.style.display = 'none';
    }
  } else {
    // Expand
    expandedCommits.add(hash);
    commitItem.classList.add('expanded');
    // Show file list
    var filesDiv = commitItem.querySelector('.commit-files');
    if (filesDiv) {
      filesDiv.style.display = 'block';
      // If we don't have diff data yet, show loading and request
      if (!commitDiffs[hash]) {
        filesDiv.innerHTML = '<div class="files-loading"><div class="spinner"></div> Loading files...</div>';
        sendMessage('REQUEST_COMMIT_DIFF', { hash: hash });
      }
    }
  }
});

// ---------------------------------------------------------------------------
// Message handling from extension host
// ---------------------------------------------------------------------------

window.addEventListener('message', function (event) {
  var msg = event.data;
  if (!msg || !msg.type) return;

  switch (msg.type) {
    case 'COMMITS_DATA': {
      var newCommits = msg.payload?.commits || [];
      // Merge file data from previously loaded diffs
      for (var i = 0; i < newCommits.length; i++) {
        var c = newCommits[i];
        if (commitDiffs[c.hash]) {
          c.files = commitDiffs[c.hash];
        }
      }
      commits = newCommits;
      isLoading = false;
      error = null;
      updateViewState();
      break;
    }

    case 'COMMITS_ERROR': {
      isLoading = false;
      error = msg.payload?.message || 'Failed to load commits';
      updateViewState();
      break;
    }

    case 'COMMIT_DIFF_DATA': {
      var hash = msg.payload?.hash;
      var files = msg.payload?.files || [];
      if (hash) {
        commitDiffs[hash] = files;
        // Also update the commit in our cached list
        for (var i = 0; i < commits.length; i++) {
          if (commits[i].hash === hash) {
            commits[i].files = files;
            break;
          }
        }
        // Re-render if this commit is expanded
        if (expandedCommits.has(hash)) {
          updateViewState();
        }
      }
      break;
    }

    case 'COMMIT_DIFF_ERROR': {
      var hash = msg.payload?.hash;
      if (hash) {
        commitDiffs[hash] = [];
        // Re-render to show error
        if (expandedCommits.has(hash)) {
          var commitItem = commitList.querySelector('[data-hash="' + hash + '"]');
          if (commitItem) {
            var filesDiv = commitItem.querySelector('.commit-files');
            if (filesDiv) {
              filesDiv.innerHTML = '<div class="files-loading">Failed to load files</div>';
            }
          }
        }
      }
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
  if (!text) return '';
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
  if (!text) return '';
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
  return text.slice(0, maxLen).replace(/\s+\S*$/, '') + '\u2026';
}

/**
 * Format a date string to a readable format.
 */
function formatDate(dateStr) {
  if (!dateStr) return '';
  try {
    var d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;

    var now = new Date();
    var diffMs = now.getTime() - d.getTime();
    var diffMins = Math.floor(diffMs / 60000);
    var diffHours = Math.floor(diffMs / 3600000);
    var diffDays = Math.floor(diffMs / 86400000);

    // Relative time for recent commits
    if (diffMins < 1) return 'just now';
    if (diffMins < 60) return diffMins + 'm ago';
    if (diffHours < 24) return diffHours + 'h ago';
    if (diffDays < 7) return diffDays + 'd ago';

    // Absolute date for older commits
    return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  } catch {
    return dateStr;
  }
}

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------

// Show loading state and request commits
updateViewState();
sendMessage('REQUEST_COMMITS', {});
