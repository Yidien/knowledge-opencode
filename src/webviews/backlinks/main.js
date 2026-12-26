// @ts-check
'use strict';

/**
 * Backlinks webview script.
 * Receives BACKLINK_DATA from the extension host and renders the panel.
 * Sends NAVIGATE / CREATE_NOTE messages back to the host.
 */

// Acquire VS Code API (only callable once per webview)
var vscode = acquireVsCodeApi();

// ── DOM references ───────────────────────────────────────────────────────────

var noteTitle = document.getElementById('note-title');
var noteTags = document.getElementById('note-tags');
var backlinksSection = document.getElementById('backlinks-section');
var backlinksList = document.getElementById('backlinks-list');
var ghostsSection = document.getElementById('ghosts-section');
var ghostsList = document.getElementById('ghosts-list');
var emptyState = document.getElementById('empty-state');
var noteHeader = document.getElementById('note-header');

// ── Message handler ──────────────────────────────────────────────────────────

window.addEventListener('message', function (event) {
  var msg = event.data;
  if (!msg || !msg.type) {
    return;
  }

  if (msg.type === 'BACKLINK_DATA') {
    render(msg.payload);
  }
});

// ── Render ───────────────────────────────────────────────────────────────────

/**
 * @param {{ title: string; tags: string[]; backlinks: Array<{source: string; sourceId: string; context: string}>; ghosts: Array<{id: string; title: string}> }} data
 */
function render(data) {
  var hasContent = data.title && (data.backlinks.length > 0 || data.ghosts.length > 0);

  // Toggle empty state
  if (!hasContent) {
    noteHeader.classList.add('hidden');
    backlinksSection.classList.add('hidden');
    ghostsSection.classList.add('hidden');
    emptyState.classList.add('visible');
    return;
  }

  emptyState.classList.remove('visible');
  noteHeader.classList.remove('hidden');

  // Title
  noteTitle.textContent = data.title;

  // Tags
  noteTags.innerHTML = '';
  if (data.tags && data.tags.length > 0) {
    noteTags.classList.remove('hidden');
    data.tags.forEach(function (tag) {
      var badge = document.createElement('span');
      badge.className = 'tag-badge';
      badge.textContent = tag;
      noteTags.appendChild(badge);
    });
  } else {
    noteTags.classList.add('hidden');
  }

  // Backlinks
  backlinksList.innerHTML = '';
  if (data.backlinks.length > 0) {
    backlinksSection.classList.remove('hidden');
    data.backlinks.forEach(function (bl) {
      var li = document.createElement('li');
      li.className = 'backlink-item';

      var source = document.createElement('div');
      source.className = 'backlink-source';
      source.textContent = bl.source;

      var context = document.createElement('div');
      context.className = 'backlink-context';
      context.textContent = bl.context;

      li.appendChild(source);
      li.appendChild(context);

      li.addEventListener('click', function () {
        vscode.postMessage({
          type: 'NAVIGATE',
          payload: { sourceId: bl.sourceId },
        });
      });

      backlinksList.appendChild(li);
    });
  } else {
    backlinksSection.classList.add('hidden');
  }

  // Ghost links
  ghostsList.innerHTML = '';
  if (data.ghosts.length > 0) {
    ghostsSection.classList.remove('hidden');
    data.ghosts.forEach(function (ghost) {
      var li = document.createElement('li');
      li.className = 'ghost-item';

      var label = document.createElement('span');
      label.className = 'ghost-label';
      label.textContent = ghost.title;

      var btn = document.createElement('button');
      btn.className = 'ghost-create-btn';
      btn.textContent = 'Create';

      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        vscode.postMessage({
          type: 'CREATE_NOTE',
          payload: { noteId: ghost.id },
        });
      });

      li.appendChild(label);
      li.appendChild(btn);
      ghostsList.appendChild(li);
    });
  } else {
    ghostsSection.classList.add('hidden');
  }
}
