import { GraphNode, GraphEdge } from '../types/graph';

/**
 * GraphViewProvider: interface for a pluggable graph visualization back-end.
 *
 * The provider is responsible for rendering the link-graph data onto a
 * visual surface (e.g. a webview, canvas, or DOM element).  Concrete
 * implementations will be added post-MVP (Sigma.js is the leading
 * candidate — see GRAPH_VIEW_RESERVED.md for details).
 */
export interface GraphViewProvider {
  /**
   * Render (or re-render) the full set of graph nodes and edges.
   * Called whenever the underlying LinkGraph changes.
   */
  render(nodes: GraphNode[], edges: GraphEdge[]): void;

  /**
   * Visually highlight a single node by its `id`.  The exact visual
   * treatment (halo, colour shift, scale) is left to the provider.
   */
  highlightNode(id: string): void;

  /**
   * Tear down the provider — release any DOM references, event
   * listeners, or WebGL contexts.
   */
  destroy(): void;
}

/**
 * GraphViewRegistry: manages the lifecycle of the active graph view
 * provider.  At most one provider can be active at a time.
 */
export class GraphViewRegistry {
  private provider: GraphViewProvider | null = null;

  /**
   * Register a provider, replacing any previously active one.
   * The old provider is destroyed before the new one takes over.
   */
  register(provider: GraphViewProvider): void {
    this.destroy();
    this.provider = provider;
  }

  /**
   * Return the currently active provider, or `null` if none is
   * registered.
   */
  getActive(): GraphViewProvider | null {
    return this.provider;
  }

  /**
   * Destroy the active provider (if any) and clear the reference.
   */
  destroy(): void {
    if (this.provider) {
      this.provider.destroy();
      this.provider = null;
    }
  }
}