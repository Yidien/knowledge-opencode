# Graph View — Reserved Interface

> **Status:** Reserved (post-MVP)  
> **Decision:** Graph visualisation is deferred per user direction. This document captures
> the planned integration points, interface contract, and performance targets so the
> implementation is straightforward when unblocked.

## Planned Feature

A **graph view** renders the wiki-link graph (`LinkGraph`) as an interactive force-directed
visualisation within a VS Code webview. Users will be able to:

- See all notes and their connections in a zoomable/pannable canvas
- Click a node to navigate to the corresponding note
- Highlight a node to locate it in the graph from an editor action
- Filter/reduce the graph by search or tag

## Interface Contract

The extension point is defined in [`graphViewExtension.ts`](./graphViewExtension.ts).

| Method | Purpose |
|---|---|
| `render(nodes, edges)` | Full graph redraw. Called when the underlying `LinkGraph` changes. |
| `highlightNode(id)` | Visually emphasise a single node (e.g. from a command or click in the editor). |
| `destroy()` | Tear-down; release all resources (DOM, WebGL, listeners). |

`GraphViewRegistry` manages at most one active provider. Registering a new provider
automatically destroys the previous one.

## Integration Points

| Point | Description |
|---|---|
| **Data source** | [`LinkGraph`](../engine/linkGraph.ts) produces `GraphNode[]` and `GraphEdge[]` via `getAllNodes()` / `getAllEdges()`. |
| **Rendering library** | **[Sigma.js](https://www.sigmajs.org/)** (v2) — WebGL-accelerated graph renderer. The provider calls `sigma.graph.addNode` / `sigma.graph.addEdge` inside `render()`. |
| **Layout** | **graphology-layout-forceatlas2** — force-directed layout bundled with Sigma.js ecosystem. Should run asynchronously so the UI stays responsive. |
| **Webview** | A VS Code webview panel hosts the Sigma.js HTML page. Communication via `postMessage` / `onDidReceiveMessage`. |
| **Highlight** | `highlightNode(id)` sets Sigma's node highlighter (colour / halo / scale). |
| **Destroy** | `sigma.kill()` and `webviewPanel.dispose()`. |

## Performance Targets

| Metric | Target | Degraded | Guardrail |
|---|---|---|---|
| **Node count** | ≤ 500 | 500–1 000 | **1 000** — hard stop via Metis guardrail |
| **Frame rate** | 30+ fps at 500 nodes | ≥ 15 fps at 1 000 nodes | — |
| **First render** | < 500 ms (cold) | < 2 s (cold) | — |
| **Layout settle** | < 3 s (500 nodes) | < 10 s (1 000 nodes) | — |

### Metis Guardrail

If a user's vault exceeds **1 000 nodes** the graph view will refuse to render and show
a message:

> *"Graph view is unavailable for vaults with more than 1 000 notes (current: {n})."*

This avoids crashing the webview or freezing the UI. The guardrail lives in the
provider implementation (not in the registry or the data layer).

## Future Work Order

1. Implement `SigmaGraphViewProvider` (implements `GraphViewProvider`)
2. Wire up `LinkGraph` change events → call `render()`
3. Create VS Code webview panel + message bridge
4. Add highlight-on-click and search/filter
5. Add Metis guardrail check before rendering