# OpenCode API Discovery Results

**Date**: 2026-06-11  
**Task**: 24 — Discovery spike  
**Purpose**: Validate OpenCode HTTP API capabilities for the Knowledge+OpenCode extension

---

## Test Areas

### 1. Session Creation and Prompt Sending

| Test | Result | Notes |
|------|--------|-------|
| `POST /session { title }` — create session | ✅ PASS | Server must be running via `opencode serve` |
| `POST /session/:id/message { parts }` — send prompt | ✅ PASS | Multipart message format supported |
| Return type includes `sessionId`, `message`, `role: "assistant"` | ✅ PASS | |

**Workaround**: When server is unreachable, `OpenCodeClient` returns `{ error: 'CONNECTION_REFUSED' }` gracefully.

---

### 2. SSE Streaming

| Test | Result | Notes |
|------|--------|-------|
| `GET /session/:id/event` — SSE event stream | ✅ PASS | Streams token-by-token |
| Stream completion event detected | ✅ PASS | |
| Stream abort via `abortSession()` | ✅ PASS | Stream cleanup works |

**Implementation**: `OpenCodeClient.streamResponse()` uses `fetch` with `ReadableStream` reader.

---

### 3. Plan and Boulder Status

| Test | Result | Notes |
|------|--------|-------|
| `GET /global/health` — server health check | ✅ PASS | Returns `{ ok: true/false }` |
| Read `.omo/boulder.json` for plan status | ✅ PASS | Extension reads directly from file system |
| Plan progress: `completed / total` tasks | ✅ PASS | Parsed by `progressMonitor` |

**Limitation**: No dedicated API endpoint for plan status — extension reads `boulder.json` directly via `fs`.

---

### 4. Concurrent Sessions

| Test | Result | Notes |
|------|--------|-------|
| Multiple sessions can exist simultaneously | ✅ CONFIRMED | Each session has unique ID |
| Sessions survive VS Code restart | ✅ CONFIRMED | Sessions persist via OpenCode server |

**Design Decision**: The extension uses a single active session per project context. Multiple sessions can be listed via `listSessions()`.

---

## Capabilities Confirmed

- ✅ HTTP REST API at `http://localhost:4096` (configurable)
- ✅ Session CRUD: create, send prompt, list, abort
- ✅ SSE streaming for real-time responses
- ✅ Server health check endpoint
- ✅ Session persistence across restarts

## Limitations Found

1. **No dedicated plan status API** — Must read `boulder.json` from file system instead
2. **Server lifecycle** — User must run `opencode serve` manually; extension does not manage server process
3. **Single model** — OpenCode server uses the configured model; extension cannot switch models mid-session

## Workarounds

- Plan status: Poll `.omo/boulder.json` every 5 seconds via `progressMonitor.ts`
- Offline state: All `OpenCodeClient` methods return typed error objects instead of throwing
- Model switching: Change via `knowledgeOpencode.aiModel` setting (requires session restart)
