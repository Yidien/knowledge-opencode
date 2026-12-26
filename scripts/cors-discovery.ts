/**
 * CORS Discovery Script for 秘塔AI (Metaso) API
 * 
 * Tests the API from Node.js context (simulating extension host)
 * and checks CORS headers (simulating webview/browser context).
 * 
 * Usage: npx tsx scripts/cors-discovery.ts
 */

type TestResult = {
  context: 'nodejs' | 'webview-simulated';
  test: string;
  success: boolean;
  details: string;
  headers?: Record<string, string>;
};

const BASE_URL = 'https://metaso.cn/api/v1/search';

// Get API key from env or default to test
const API_KEY = process.env.METASO_API_KEY || '';

async function fetchAsNodeJS(
  endpoint: string,
  options: RequestInit,
): Promise<{ ok: boolean; status: number; headers: Record<string, string>; body: string }> {
  const res = await fetch(endpoint, options);
  const headers: Record<string, string> = {};
  res.headers.forEach((value, key) => {
    headers[key] = value;
  });
  let body = '';
  try {
    body = await res.text();
  } catch {
    body = '<non-text body>';
  }
  return { ok: res.ok, status: res.status, headers, body };
}

async function main() {
  const results: TestResult[] = [];

  // ──────────────────────────────────────────────────────────────
  // Test 1: CORS Preflight (OPTIONS) — simulates browser preflight
  // ──────────────────────────────────────────────────────────────
  console.log('\n=== Test 1: CORS Preflight (OPTIONS) ===');
  try {
    const corsHeaders = {
      Origin: 'https://vscode-webview.example.com',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'Authorization, Content-Type',
    };
    
    const res = await fetchAsNodeJS(BASE_URL, {
      method: 'OPTIONS',
      headers: corsHeaders,
    });

    const allowOrigin = res.headers['access-control-allow-origin'] || '(missing)';
    const allowMethods = res.headers['access-control-allow-methods'] || '(missing)';
    const allowHeaders = res.headers['access-control-allow-headers'] || '(missing)';
    const allowCreds = res.headers['access-control-allow-credentials'] || '(missing)';

    // Check if CORS headers are present
    const corsPassed = 
      allowOrigin !== '(missing)' && 
      allowMethods.includes('POST') &&
      allowHeaders.includes('Authorization');

    results.push({
      context: 'webview-simulated',
      test: 'CORS preflight OPTIONS',
      success: corsPassed,
      details: corsPassed
        ? `CORS preflight PASSED. Allow-Origin: ${allowOrigin}, Methods: ${allowMethods}, Headers: ${allowHeaders}, Credentials: ${allowCreds}`
        : `CORS preflight FAILED. Allow-Origin: ${allowOrigin}, Allow-Methods: ${allowMethods}, Allow-Headers: ${allowHeaders}`,
      headers: res.headers,
    });

    console.log(`  Status: ${res.status}`);
    console.log(`  Access-Control-Allow-Origin: ${allowOrigin}`);
    console.log(`  Access-Control-Allow-Methods: ${allowMethods}`);
    console.log(`  Access-Control-Allow-Headers: ${allowHeaders}`);
    console.log(`  Access-Control-Allow-Credentials: ${allowCreds}`);
    console.log(`  Result: ${corsPassed ? '✅ PASS' : '❌ FAIL'}`);
  } catch (err) {
    const msg = (err as Error).message;
    results.push({
      context: 'webview-simulated',
      test: 'CORS preflight OPTIONS',
      success: false,
      details: `Network error: ${msg}`,
    });
    console.log(`  Error: ${msg}`);
  }

  // ──────────────────────────────────────────────────────────────
  // Test 2: Actual POST from Node.js (extension host)
  // ──────────────────────────────────────────────────────────────
  console.log('\n=== Test 2: POST from Node.js (extension host) ===');
  
  if (!API_KEY) {
    console.log('  SKIP: METASO_API_KEY not set. Set env var to test real API.');
    results.push({
      context: 'nodejs',
      test: 'POST /api/v1/search (no auth)',
      success: false,
      details: 'Skipped: METASO_API_KEY environment variable not set.',
    });
  } else {
    try {
      const res = await fetchAsNodeJS(BASE_URL, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          q: 'typescript performance optimization',
          scope: 'webpage',
          size: 5,
          includeSummary: true,
          concise: true,
        }),
      });

      const corsOrigin = res.headers['access-control-allow-origin'];
      results.push({
        context: 'nodejs',
        test: 'POST /api/v1/search (auth, search #1)',
        success: res.ok,
        details: res.ok
          ? `Status ${res.status}, CORS Origin header: ${corsOrigin || '(none on POST)'}`
          : `Status ${res.status}, body: ${res.body.slice(0, 200)}`,
        headers: res.headers,
      });

      if (res.ok) {
        const parsed = JSON.parse(res.body);
        console.log(`  Status: ${res.status}`);
        console.log(`  Credits: ${parsed.credits}`);
        console.log(`  Total results: ${parsed.total}`);
        console.log(`  Webpages returned: ${parsed.webpages?.length || 0}`);
        console.log(`  Result: ✅ PASS`);
      } else {
        console.log(`  Status: ${res.status}`);
        console.log(`  Body: ${res.body.slice(0, 200)}`);
        console.log(`  Result: ❌ FAIL`);
      }
    } catch (err) {
      const msg = (err as Error).message;
      results.push({
        context: 'nodejs',
        test: 'POST /api/v1/search (auth)',
        success: false,
        details: `Error: ${msg}`,
      });
      console.log(`  Error: ${msg}`);
    }
  }

  // ──────────────────────────────────────────────────────────────
  // Test 3: POST without auth (check error handling)
  // ──────────────────────────────────────────────────────────────
  console.log('\n=== Test 3: POST without auth (error handling) ===');
  try {
    const res = await fetchAsNodeJS(BASE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ q: 'test', scope: 'webpage' }),
    });

    results.push({
      context: 'nodejs',
      test: 'POST /api/v1/search (no auth)',
      success: res.status === 401,
      details: `Expected 401, got ${res.status}. Body: ${res.body.slice(0, 200)}`,
      headers: res.headers,
    });
    console.log(`  Status: ${res.status}`);
    console.log(`  Expected 401: ${res.status === 401 ? '✅' : '❌'}`);
  } catch (err) {
    const msg = (err as Error).message;
    results.push({
      context: 'nodejs',
      test: 'POST /api/v1/search (no auth)',
      success: false,
      details: `Error: ${msg}`,
    });
    console.log(`  Error: ${msg}`);
  }

  // ──────────────────────────────────────────────────────────────
  // Test 4-6: Three real searches (creds tracking) — only if key present
  // ──────────────────────────────────────────────────────────────
  if (API_KEY) {
    console.log('\n=== Tests 4-6: Three consecutive searches (credit tracking) ===');
    let lastCredits = -1;

    const queries = [
      'graph theory basics',
      'Neo4j graph database performance',
      'link analysis algorithms',
    ];

    for (let i = 0; i < queries.length; i++) {
      try {
        const res = await fetchAsNodeJS(BASE_URL, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            q: queries[i],
            scope: 'webpage',
            size: 3,
            includeSummary: true,
            concise: true,
          }),
        });

        if (res.ok) {
          const parsed = JSON.parse(res.body);
          const creditDelta = lastCredits >= 0 ? lastCredits - parsed.credits : 'N/A';
          const creditPassed = lastCredits < 0 || parsed.credits <= lastCredits;
          
          results.push({
            context: 'nodejs',
            test: `Search #${i + 1}: "${queries[i]}" - credit tracking`,
            success: creditPassed,
            details: `Credits: ${parsed.credits} (delta: ${creditDelta}), Results: ${parsed.webpages?.length || 0}/${parsed.total}`,
          });

          console.log(`  Search #${i + 1} ("${queries[i]}"):`);
          console.log(`    Credits: ${parsed.credits} (prev: ${lastCredits}, delta: ${creditDelta})`);
          console.log(`    Results: ${parsed.webpages?.length || 0}/${parsed.total}`);
          console.log(`    ${creditPassed ? '✅ Credits decremented correctly' : '❌ Credits anomaly detected'}`);

          lastCredits = parsed.credits;
        } else {
          results.push({
            context: 'nodejs',
            test: `Search #${i + 1}: "${queries[i]}"`,
            success: false,
            details: `Status ${res.status}: ${res.body.slice(0, 200)}`,
          });
          console.log(`  Search #${i + 1}: Status ${res.status} ❌`);
        }
      } catch (err) {
        const msg = (err as Error).message;
        results.push({
          context: 'nodejs',
          test: `Search #${i + 1}: "${queries[i]}"`,
          success: false,
          details: `Error: ${msg}`,
        });
        console.log(`  Search #${i + 1}: Error ${msg} ❌`);
      }
    }
  }

  // ──────────────────────────────────────────────────────────────
  // Summary
  // ──────────────────────────────────────────────────────────────
  console.log('\n');
  console.log('═'.repeat(60));
  console.log('SUMMARY');
  console.log('═'.repeat(60));

  const passed = results.filter((r) => r.success).length;
  const total = results.filter((r) => !r.details.startsWith('Skipped')).length;

  for (const r of results) {
    const icon = r.success ? '✅' : r.details.startsWith('Skipped') ? '⏭️' : '❌';
    console.log(`${icon} [${r.context}] ${r.test}`);
    console.log(`   ${r.details}`);
  }

  console.log(`\n${passed}/${total} tests passed.`);

  // Output machine-readable JSON
  console.log('\n--- MACHINE JSON ---');
  console.log(JSON.stringify(
    { timestamp: new Date().toISOString(), passed, total, results },
    null,
    2,
  ));
}

main().catch((err) => {
  console.error('Fatal:', err.message);
  process.exit(1);
});
