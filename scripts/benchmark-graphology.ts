/**
 * Graphology Benchmark: 500 nodes + 2000 edges
 * 
 * Tests the graphology library against the scale that LinkGraph would handle
 * in a medium-sized knowledge base.
 * 
 * Measures:
 *   - Init time (building the graph)
 *   - getBacklinks query speed
 *   - getAllNodes query speed
 *   - getAllEdges query speed
 *   - Memory usage
 * 
 * Usage: npx tsx scripts/benchmark-graphology.ts
 */

import Graph from 'graphology';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const NODE_COUNT = 500;
const EDGE_COUNT = 2000;
const ITERATIONS = 100;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function measureMs(fn: () => void): number {
  const start = performance.now();
  fn();
  return performance.now() - start;
}

function benchmark(fn: () => void, iterations: number = ITERATIONS) {
  for (let i = 0; i < 5; i++) fn(); // warmup

  const times: number[] = [];
  for (let i = 0; i < iterations; i++) {
    times.push(measureMs(fn));
  }

  times.sort((a, b) => a - b);
  const avg = times.reduce((s, t) => s + t, 0) / times.length;
  const min = times[0];
  const max = times[times.length - 1];
  const p50 = times[Math.floor(times.length * 0.5)];
  const p95 = times[Math.floor(times.length * 0.95)];
  const p99 = times[Math.floor(times.length * 0.99)];

  return { avg, min, max, p50, p95, p99, iterations };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  console.log('='.repeat(70));
  console.log('GRAPHOLOGY BENCHMARK');
  console.log(`  ${NODE_COUNT} nodes x ${EDGE_COUNT} edges`);
  console.log(`  Node.js ${process.version}`);
  console.log('='.repeat(70));

  const memBefore = {
    heap: process.memoryUsage().heapUsed,
    rss: process.memoryUsage().rss,
  };
  console.log(`\nMemory before: heap=${(memBefore.heap / 1024 / 1024).toFixed(2)} MB, RSS=${(memBefore.rss / 1024 / 1024).toFixed(2)} MB`);

  // --- 1. Graph Construction ---
  console.log(`\n--- 1. Graph Construction ---`);
  
  const graph = new Graph({ type: 'directed', multi: false });

  const addNodesTime = measureMs(() => {
    for (let i = 0; i < NODE_COUNT; i++) {
      graph.addNode(`node-${i}`, {
        title: `Note ${i}: A Sample Note Title`,
        isGhost: false,
        createdAt: new Date().toISOString(),
      });
    }
  });
  console.log(`  Add ${NODE_COUNT} nodes: ${addNodesTime.toFixed(2)} ms (${(addNodesTime / NODE_COUNT * 1000).toFixed(2)} us/node)`);

  const addEdgesTime = measureMs(() => {
    let edgeCount = 0;
    for (let i = 0; i < NODE_COUNT && edgeCount < EDGE_COUNT; i++) {
      for (let j = 0; j < 4 && edgeCount < EDGE_COUNT; j++) {
        const target = (i * 7 + j * 13 + 31) % NODE_COUNT;
        if (target !== i) {
          graph.addEdge(`node-${i}`, `node-${target}`, {
            displayText: `Link from ${i} to ${target}`,
          });
          edgeCount++;
        }
      }
    }
  });
  console.log(`  Add ${EDGE_COUNT} edges: ${addEdgesTime.toFixed(2)} ms (${(addEdgesTime / EDGE_COUNT * 1000).toFixed(2)} us/edge)`);

  const totalInitTime = addNodesTime + addEdgesTime;
  console.log(`  Total init: ${totalInitTime.toFixed(2)} ms`);

  // --- Memory after ---
  const memAfter = {
    heap: process.memoryUsage().heapUsed,
    rss: process.memoryUsage().rss,
  };
  const heapDelta = (memAfter.heap - memBefore.heap) / 1024 / 1024;
  const rssDelta = (memAfter.rss - memBefore.rss) / 1024 / 1024;
  console.log(`\nMemory after graph: heap=${(memAfter.heap / 1024 / 1024).toFixed(2)} MB, RSS=${(memAfter.rss / 1024 / 1024).toFixed(2)} MB`);
  console.log(`  Delta: heap=+${heapDelta.toFixed(2)} MB, RSS=+${rssDelta.toFixed(2)} MB`);

  // --- 2. getBacklinks equivalent ---
  console.log(`\n--- 2. Backlinks Query (in-degree by full edge scan) ---`);
  const targetNode = 'node-0';

  const backlinksResult = benchmark(() => {
    const backlinks: { source: string; displayText: string }[] = [];
    graph.forEachEdge((_edge, attrs, source, target) => {
      if (target === targetNode) {
        backlinks.push({ source, displayText: attrs.displayText || '' });
      }
    });
  });

  let actualInDegree = 0;
  graph.forEachEdge((_edge, _attrs, _source, target) => {
    if (target === targetNode) actualInDegree++;
  });

  console.log(`  Backlinks for "${targetNode}" (in-degree=${actualInDegree}):`);
  console.log(`    avg: ${(backlinksResult.avg * 1000).toFixed(2)} us, p50: ${(backlinksResult.p50 * 1000).toFixed(2)} us, p95: ${(backlinksResult.p95 * 1000).toFixed(2)} us`);
  console.log(`    NOTE: graphology has NO direct in-neighbor iterator — must scan ALL ${EDGE_COUNT} edges!`);

  // --- 3. getAllNodes ---
  console.log(`\n--- 3. getAllNodes ---`);

  const nodesResult = benchmark(() => {
    const nodes: { id: string; title: string; isGhost: boolean }[] = [];
    graph.forEachNode((node, attrs) => {
      nodes.push({
        id: node,
        title: attrs.title as string || node,
        isGhost: (attrs.isGhost as boolean) || false,
      });
    });
  });

  console.log(`  Iterate all ${NODE_COUNT} nodes + collect attrs:`);
  console.log(`    avg: ${nodesResult.avg.toFixed(4)} ms, p50: ${nodesResult.p50.toFixed(4)} ms, p95: ${nodesResult.p95.toFixed(4)} ms`);

  // --- 4. getAllEdges ---
  console.log(`\n--- 4. getAllEdges ---`);

  const edgesResult = benchmark(() => {
    const edges: { source: string; target: string; displayText?: string }[] = [];
    graph.forEachEdge((_edge, attrs, source, target) => {
      edges.push({
        source,
        target,
        displayText: attrs.displayText as string | undefined,
      });
    });
  });

  console.log(`  Iterate all ${EDGE_COUNT} edges + collect attrs:`);
  console.log(`    avg: ${edgesResult.avg.toFixed(4)} ms, p50: ${edgesResult.p50.toFixed(4)} ms, p95: ${edgesResult.p95.toFixed(4)} ms`);

  // --- 5. hasNode ---
  console.log(`\n--- 5. hasNode (existence check) ---`);

  const hasNodeResult = benchmark(() => {
    for (let i = 0; i < ITERATIONS; i++) {
      graph.hasNode(`node-${i % NODE_COUNT}`);
    }
  });

  console.log(`  Check ${ITERATIONS} random nodes:`);
  console.log(`    avg per lookup: ${(hasNodeResult.avg / ITERATIONS * 1000).toFixed(2)} us`);

  // --- 6. API Mapping ---
  console.log(`\n--- 6. API Mapping Comparison ---`);
  console.log(`  LinkGraph API         -> Graphology API`);
  console.log(`  ----------------------------------------------------------------`);
  console.log(`  getOutboundLinks(id)  -> graph.forEachOutboundNeighbor(id, fn)`);
  console.log(`  getBacklinks(id)      -> graph.forEachEdge(fn) with target filter*`);
  console.log(`  getAllNodes()         -> graph.forEachNode(fn)`);
  console.log(`  getAllEdges()         -> graph.forEachEdge(fn)`);
  console.log(`  hasNode(id)           -> graph.hasNode(id)`);
  console.log(`  addNote(id, links)    -> graph.addNode + graph.addEdge`);
  console.log(`  removeNote(id)        -> graph.dropNode(id)`);
  console.log(`  getStats()            -> graph.order, graph.size`);
  console.log(`  clear()               -> graph.clear()`);
  console.log(`  * getBacklinks: NO direct API — must scan ALL edges. O(E).`);

  // --- 7. Ghost nodes ---
  console.log(`\n--- 7. Ghost Node Simulation ---`);
  const ghostInit = measureMs(() => {
    for (let i = 0; i < 50; i++) {
      const ghostId = `ghost-${i}`;
      if (!graph.hasNode(ghostId)) {
        graph.addNode(ghostId, { isGhost: true, title: `Ghost ${i}` });
        graph.addEdge(`node-${i * 10}`, ghostId, { displayText: `-> Ghost ${i}` });
      }
    }
  });
  console.log(`  Add 50 ghost nodes + edges: ${ghostInit.toFixed(2)} ms`);

  const ghostQuery = benchmark(() => {
    const ghosts: string[] = [];
    graph.forEachNode((node, attrs) => {
      if (attrs.isGhost) ghosts.push(node);
    });
  });
  console.log(`  Filter all ghosts: avg ${ghostQuery.avg.toFixed(4)} ms`);

  // --- 8. Orphans ---
  console.log(`\n--- 8. Orphan Detection ---`);

  const orphanQuery = benchmark(() => {
    const orphans: string[] = [];
    graph.forEachNode((node, attrs) => {
      if (!attrs.isGhost) {
        const outDegree = graph.outDegree(node);
        const inDegree = graph.inDegree(node);
        if (outDegree === 0 && inDegree === 0) {
          orphans.push(node);
        }
      }
    });
  });
  console.log(`  Detect orphans: avg ${orphanQuery.avg.toFixed(4)} ms`);

  // --- Summary ---
  console.log(`\n`);
  console.log('='.repeat(70));
  console.log('SUMMARY');
  console.log('='.repeat(70));
  console.log(`  Scale:                ${NODE_COUNT} nodes x ${EDGE_COUNT} edges`);
  console.log(`  Init:                 ${totalInitTime.toFixed(2)} ms`);
  console.log(`  Memory delta:         +${heapDelta.toFixed(2)} MB heap, +${rssDelta.toFixed(2)} MB RSS`);
  console.log(`  Backlinks:            ${(backlinksResult.avg * 1000).toFixed(2)} us avg (full scan of ${EDGE_COUNT} edges!)`);
  console.log(`  getAllNodes:          ${nodesResult.avg.toFixed(4)} ms avg`);
  console.log(`  getAllEdges:          ${edgesResult.avg.toFixed(4)} ms avg`);
  console.log(`  hasNode:              ${(hasNodeResult.avg / ITERATIONS * 1000).toFixed(2)} us avg`);
  console.log(`  Orphans:              ${orphanQuery.avg.toFixed(4)} ms avg`);

  // Machine JSON
  console.log(`\n--- MACHINE JSON ---`);
  console.log(JSON.stringify({
    timestamp: new Date().toISOString(),
    config: { nodes: NODE_COUNT, edges: EDGE_COUNT, iterations: ITERATIONS },
    env: { node: process.version, arch: process.arch, platform: process.platform },
    metrics: {
      init: {
        addNodesMs: addNodesTime,
        addEdgesMs: addEdgesTime,
        totalMs: totalInitTime,
        usPerNode: addNodesTime / NODE_COUNT * 1000,
        usPerEdge: addEdgesTime / EDGE_COUNT * 1000,
      },
      memory: {
        heapDeltaMB: heapDelta,
        rssDeltaMB: rssDelta,
      },
      queries: {
        backlinksUs: { avg: backlinksResult.avg * 1000, p50: backlinksResult.p50 * 1000, p95: backlinksResult.p95 * 1000 },
        getAllNodesMs: { avg: nodesResult.avg, p50: nodesResult.p50, p95: nodesResult.p95 },
        getAllEdgesMs: { avg: edgesResult.avg, p50: edgesResult.p50, p95: edgesResult.p95 },
        hasNodeUs: hasNodeResult.avg / ITERATIONS * 1000,
        orphansMs: orphanQuery.avg,
      },
    },
  }, null, 2));
}

main().catch((err) => {
  console.error('Fatal:', err.message);
  process.exit(1);
});
