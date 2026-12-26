/**
 * AI Discussion Chat — Webview client script.
 *
 * Communicates with the extension host via VS Code postMessage API.
 * Message types (mirrors src/types/webview.ts):
 *   SEND_PROMPT       — user sends a message
 *   STREAM_CHUNK       — AI response chunk arrives
 *   CONVERSATION_SAVE  — request to save conversation
 *   ERROR              — error from extension host
 */

// ---------------------------------------------------------------------------
// VS Code API
// ---------------------------------------------------------------------------

const vscode = acquireVsCodeApi();

// ---------------------------------------------------------------------------
// DOM references
// ---------------------------------------------------------------------------

const messageList = document.getElementById('message-list');
const emptyState = document.getElementById('empty-state');
const chatInput = document.getElementById('chat-input');
const sendBtn = document.getElementById('send-btn');
const streamingIndicator = document.getElementById('streaming-indicator');
const offlineBanner = document.getElementById('offline-banner');
const retryBtn = document.getElementById('retry-btn');

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

let isStreaming = false;
let currentAssistantEl = null;
let currentAssistantContent = '';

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
// Markdown rendering (simple, no dependencies)
// ---------------------------------------------------------------------------

/**
 * Render minimal markdown to HTML.
 * Handles: code blocks, inline code, bold, italic, links, lists, headings, blockquotes.
 */
function renderMarkdown(text) {
  let html = escapeHtml(text);

  // Code blocks: ```lang\n...\n```
  html = html.replace(/```(\w*)\n([\s\S]*?)```/g, function (_match, lang, code) {
    return '<pre><code class="lang-' + lang + '">' + code.trim() + '</code></pre>';
  });

  // Inline code: `...`
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');

  // Headings: ### / ## / #  (must come before other line-level transforms)
  html = html.replace(/^### (.+)$/gm, '<h3>$1</h3>');
  html = html.replace(/^## (.+)$/gm, '<h2>$1</h2>');
  html = html.replace(/^# (.+)$/gm, '<h1>$1</h1>');

  // Blockquotes: > ...
  html = html.replace(/^&gt; (.+)$/gm, '<blockquote>$1</blockquote>');

  // Bold: **...**
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

  // Italic: *...*
  html = html.replace(/\*(.+?)\*/g, '<em>$1</em>');

  // Links: [text](url)
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank">$1</a>');

  // Unordered lists: - item
  html = html.replace(/^- (.+)$/gm, '<li>$1</li>');
  html = html.replace(/(<li>.*<\/li>\n?)+/g, '<ul>$&</ul>');

  // Ordered lists: 1. item
  html = html.replace(/^\d+\. (.+)$/gm, '<li>$1</li>');
  // Wrap consecutive <li> not already in <ul> into <ol>
  html = html.replace(/(?<!<\/ul>)(<li>.*<\/li>\n?)+(?!(<\/ul>))/g, function (match) {
    if (match.includes('<ul>')) return match;
    return '<ol>' + match + '</ol>';
  });

  return html;
}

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

// ---------------------------------------------------------------------------
// UI helpers
// ---------------------------------------------------------------------------

/**
 * Create a message bubble element.
 */
function createMessageEl(role, content) {
  const el = document.createElement('div');
  el.className = 'message ' + role;

  if (role === 'assistant') {
    el.innerHTML = renderMarkdown(content);
  } else {
    el.textContent = content;
  }

  return el;
}

/**
 * Scroll message list to bottom.
 */
function scrollToBottom() {
  messageList.scrollTop = messageList.scrollHeight;
}

/**
 * Toggle empty state visibility.
 */
function updateEmptyState() {
  const hasMessages = messageList.querySelector('.message');
  if (hasMessages) {
    emptyState.classList.add('hidden');
  } else {
    emptyState.classList.remove('hidden');
  }
}

/**
 * Show/hide streaming indicator.
 */
function setStreaming(streaming) {
  isStreaming = streaming;
  if (streaming) {
    streamingIndicator.classList.remove('hidden');
    sendBtn.disabled = true;
  } else {
    streamingIndicator.classList.add('hidden');
    sendBtn.disabled = false;
    chatInput.focus();
  }
}

/**
 * Show/hide offline banner.
 */
function setOffline(offline) {
  if (offline) {
    offlineBanner.classList.remove('hidden');
  } else {
    offlineBanner.classList.add('hidden');
  }
}

/**
 * Auto-resize textarea to fit content.
 */
function autoResize() {
  chatInput.style.height = 'auto';
  chatInput.style.height = Math.min(chatInput.scrollHeight, 120) + 'px';
}

// ---------------------------------------------------------------------------
// Event handlers
// ---------------------------------------------------------------------------

/**
 * Send the current input as a user message.
 */
function handleSend() {
  const text = chatInput.value.trim();
  if (!text || isStreaming) return;

  // Add user message to UI
  const userEl = createMessageEl('user', text);
  messageList.appendChild(userEl);
  updateEmptyState();
  scrollToBottom();

  // Send to extension host
  sendMessage('SEND_PROMPT', { text });

  // Clear input
  chatInput.value = '';
  autoResize();

  // Start streaming state
  setStreaming(true);
  currentAssistantEl = null;
  currentAssistantContent = '';
}

// Send button click
sendBtn.addEventListener('click', handleSend);

// Enter to send (Shift+Enter for newline)
chatInput.addEventListener('keydown', function (e) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    handleSend();
  }
});

// Auto-resize textarea
chatInput.addEventListener('input', autoResize);

// Retry button
retryBtn.addEventListener('click', function () {
  sendMessage('RETRY_CONNECTION', {});
});

// ---------------------------------------------------------------------------
// Message handling from extension host
// ---------------------------------------------------------------------------

window.addEventListener('message', function (event) {
  const msg = event.data;
  if (!msg || !msg.type) return;

  switch (msg.type) {
    case 'STREAM_CHUNK': {
      const chunk = msg.payload;
      if (!chunk) return;

      // Connection refused sentinel
      if (chunk === '[CONNECTION_REFUSED]') {
        setOffline(true);
        setStreaming(false);
        // Remove incomplete assistant bubble if any
        if (currentAssistantEl) {
          currentAssistantEl.remove();
          currentAssistantEl = null;
          currentAssistantContent = '';
        }
        updateEmptyState();
        return;
      }

      // Create assistant bubble on first chunk
      if (!currentAssistantEl) {
        currentAssistantEl = createMessageEl('assistant', '');
        messageList.appendChild(currentAssistantEl);
        updateEmptyState();
      }

      // Append chunk and re-render
      currentAssistantContent += chunk;
      currentAssistantEl.innerHTML = renderMarkdown(currentAssistantContent);
      scrollToBottom();
      break;
    }

    case 'STREAM_DONE': {
      setStreaming(false);
      currentAssistantEl = null;
      currentAssistantContent = '';
      break;
    }

    case 'ERROR': {
      const errorMsg = msg.payload?.message || msg.payload || 'Unknown error';

      // Show error as assistant message
      const errorEl = createMessageEl('assistant', '⚠ Error: ' + errorMsg);
      messageList.appendChild(errorEl);
      updateEmptyState();
      scrollToBottom();

      setStreaming(false);
      currentAssistantEl = null;
      currentAssistantContent = '';
      break;
    }

    case 'OFFLINE': {
      setOffline(true);
      setStreaming(false);
      break;
    }

    case 'ONLINE': {
      setOffline(false);
      break;
    }

    case 'LOAD_CONVERSATION': {
      // Load previous conversation messages
      const messages = msg.payload?.messages || [];
      if (messages.length > 0) {
        // Clear existing messages (but keep empty state element)
        const existing = messageList.querySelectorAll('.message');
        existing.forEach(function (el) { el.remove(); });

        // Add each message
        for (const m of messages) {
          const el = createMessageEl(m.role, m.content);
          messageList.appendChild(el);
        }
        updateEmptyState();
        scrollToBottom();
      }
      break;
    }
  }
});

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------

// Focus input on load
chatInput.focus();

// Notify extension host that webview is ready
sendMessage('WEBVIEW_READY', {});
