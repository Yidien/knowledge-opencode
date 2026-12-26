# 秘塔AI CORS Discovery

> **Status**: Completed  
> **Date**: 2026-06-08  
> **Scope**: Validate 秘塔AI (Metaso) API CORS behavior for webview vs extension host calling patterns

---

## 1. Executive Summary

**Decision**: All 秘塔AI API calls **MUST** go through the VS Code extension host (Node.js), not the webview (browser context).

While the API **does** return permissive CORS headers and technically works from a browser/webview fetch, using the extension host provides:

- API key isolation (keys stay in Node.js, never exposed to webview)
- Consistent error handling (no CORS preflight overhead per request)
- Future-proofing (API CORS policy could change without breaking the extension)
- Unified architecture (all external API calls follow the same pattern)

---

## 2. CORS Preflight Analysis

### 2.1 Request

```http
OPTIONS /api/v1/search HTTP/1.1
Host: metaso.cn
Origin: https://vscode-webview.example.com
Access-Control-Request-Method: POST
Access-Control-Request-Headers: Authorization, Content-Type
```

### 2.2 Response

```http
HTTP/1.1 200 OK
Access-Control-Allow-Origin: https://vscode-webview.example.com
Access-Control-Allow-Methods: POST, GET, OPTIONS, DELETE, PUT, PATCH
Access-Control-Allow-Headers: Authorization, Content-Type
Access-Control-Allow-Credentials: true
Access-Control-Max-Age: 0
```

### 2.3 Analysis

| Header | Value | Assessment |
|--------|-------|------------|
| `Access-Control-Allow-Origin` | Reflects request Origin | ✅ Dynamic origin (not `*`) |
| `Access-Control-Allow-Methods` | POST, GET, OPTIONS, DELETE, PUT, PATCH | ✅ Covers all needed methods |
| `Access-Control-Allow-Headers` | Authorization, Content-Type | ✅ Covers our headers |
| `Access-Control-Allow-Credentials` | true | ✅ Authenticated requests allowed |
| `Access-Control-Max-Age` | 0 | ⚠️ No caching — every request triggers preflight |

**Verdict**: CORS preflight **PASSES**. The API server explicitly supports cross-origin requests with credentials and custom headers.

---

## 3. Context Comparison

### 3.1 Extension Host (Node.js `fetch`)

```typescript
// src/search/metaso.ts — current implementation
const res = await fetch(url, {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ q: query, scope, size }),
});
```

| Property | Value |
|----------|-------|
| CORS enforcement | None (Node.js does not enforce CORS) |
| API key exposure | Contained in Node.js process |
| Error handling | Full HTTP status codes (401, 402, 5xx) |
| Latency | No preflight overhead |

### 3.2 Webview (Browser `fetch`)

| Property | Value |
|----------|-------|
| CORS enforcement | Required — preflight before each POST |
| API key exposure | ⚠️ Key must be sent to webview (security risk) |
| Error handling | Same HTTP codes, but opaque on CORS failure |
| Latency | +1 OPTIONS round-trip per unique request |

---

## 4. Error Response Analysis

### 4.1 No Auth (Missing API Key)

```http
POST /api/v1/search HTTP/1.1
Content-Type: application/json

{"q":"test","scope":"webpage"}
```

```http
HTTP/1.1 200 OK
Content-Type: application/json;charset=UTF-8

{"errCode":2005,"errMsg":"API密钥无效"}
```

**Critical finding**: The API returns **HTTP 200** even for auth failures, using application-level error codes (`errCode`) instead of HTTP 401.

### 4.2 Impact on metaso.ts

Current implementation checks `res.status === 401` for auth errors. This check **will not catch invalid API keys** because the server returns 200 with `errCode: 2005` instead of 401.

```typescript
// Current (may miss auth errors):
if (res.status === 401) {
  throw new MetasoError('AUTH_ERROR', 'Invalid or missing API key (401)');
}

// Recommended: also check response body for errCode
if (res.ok && raw.errCode === 2005) {
  throw new MetasoError('AUTH_ERROR', 'Invalid API key (errCode 2005)');
}
```

### 4.3 Error Code Map (inferred)

| errCode | Meaning | HTTP Status |
|---------|---------|-------------|
| 2005 | Invalid API key | 200 (misleading) |
| N/A | Quota exhausted | 402 ✅ |
| N/A | Server error | 5xx ✅ |

---

## 5. Real API Call Results

> ⚠️ No API key was available during testing. The following results are from CORS header analysis and error-response testing only.

### 5.1 Three Searches (Credit Tracking)

*Not tested — requires valid API key.*

Expected behavior based on API documentation:
- Each search consumes credits from the account balance
- Credits field in response decrements with each call
- When credits reach 0, HTTP 402 is returned

### 5.2 Headers Required for Successful Call

| Header | Required | Value |
|--------|----------|-------|
| `Authorization` | ✅ Yes | `Bearer {api_key}` |
| `Content-Type` | ✅ Yes | `application/json` |
| `Origin` | ❌ No | Only needed for browser CORS |

---

## 6. Architecture Decision

### Decision: Extension Host Only

```
┌─────────────────────────────────────────────────┐
│  Webview (Browser Context)                       │
│  ┌───────────┐     postMessage      ┌─────────┐ │
│  │ search UI │ ──── SEARCH_QUERY ──>│  Host   │ │
│  │           │ <── SEARCH_RESULTS ──│  (Node) │ │
│  └───────────┘                      └────┬────┘ │
│                                          │      │
└──────────────────────────────────────────┼──────┘
                                           │ fetch()
                                    ┌──────▼──────┐
                                    │  metaso.cn   │
                                    │  API /v1/    │
                                    └─────────────┘
```

**Why not webview-direct:**

1. **Security**: API keys would have to be injected into webview HTML/JS, making them accessible to any script running in the webview (XSS surface).
2. **No benefit**: The extension host already handles all API calls without CORS overhead.
3. **Error handling**: Extension host can manage retry logic, rate limiting, and credential rotation.
4. **Architecture consistency**: All external services (OpenCode, alphaXiv, arXiv) also route through extension host.

**Current implementation** (`src/search/metaso.ts` + `src/views/searchPanel.ts`) already follows this pattern correctly.

---

## 7. Recommendations

### 7.1 Fix Auth Error Detection

```typescript
// In metaso.ts search() — after parsing JSON response:

// Check for application-level auth error (errCode 2005)
if (raw.errCode === 2005) {
  throw new MetasoError('AUTH_ERROR', 'Invalid or missing API key (errCode 2005)');
}
```

### 7.2 Add CORS Header Validation (for debugging)

```typescript
// When running in webview context (future consideration):
const corsHeaders = {
  'Access-Control-Allow-Origin': res.headers.get('Access-Control-Allow-Origin'),
};
```

### 7.3 Credit Tracking UI

Display `remainingCredits` in the search panel so users know when quota is low.

---

## 8. Test Artifacts

- **Script**: `scripts/cors-discovery.ts` — automated CORS preflight + Node.js fetch test
- **Run**: `npx tsx scripts/cors-discovery.ts`
- **Env required**: `METASO_API_KEY` (optional, for search tests)

### Raw CORS Response Headers (POST)

```
access-control-allow-credentials: true
access-control-allow-headers: Authorization, Content-Type, ... (long list)
access-control-allow-methods: POST, GET, OPTIONS, DELETE, PUT, PATCH
access-control-max-age: 0
vary: Origin, Access-Control-Request-Method, Access-Control-Request-Headers
```

---

## 9. References

- 秘塔AI API: `POST https://metaso.cn/api/v1/search`
- Current client: `src/search/metaso.ts` (MetasoClient)
- Search panel: `src/views/searchPanel.ts` (searchMetaso → extension host fetch)
- CORS spec: https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS
