import { describe, it, expect, beforeEach } from 'vitest';
import { GraphViewProvider, GraphViewRegistry } from '../graphViewExtension';
import { GraphNode, GraphEdge } from '../../types/graph';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** A simple spy provider for verifying registry behaviour. */
class SpyProvider implements GraphViewProvider {
  public renderCalls: { nodes: GraphNode[]; edges: GraphEdge[] }[] = [];
  public highlightCalls: string[] = [];
  public destroyed = false;

  render(nodes: GraphNode[], edges: GraphEdge[]): void {
    this.renderCalls.push({ nodes, edges });
  }

  highlightNode(id: string): void {
    this.highlightCalls.push(id);
  }

  destroy(): void {
    this.destroyed = true;
  }
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

describe('GraphViewRegistry', () => {
  let registry: GraphViewRegistry;

  beforeEach(() => {
    registry = new GraphViewRegistry();
  });

  // -----------------------------------------------------------------------
  // getActive
  // -----------------------------------------------------------------------

  it('returns null when no provider is registered', () => {
    expect(registry.getActive()).toBeNull();
  });

  // -----------------------------------------------------------------------
  // register / getActive
  // -----------------------------------------------------------------------

  it('returns the registered provider via getActive', () => {
    const provider = new SpyProvider();
    registry.register(provider);
    expect(registry.getActive()).toBe(provider);
  });

  // -----------------------------------------------------------------------
  // register destroys old provider
  // -----------------------------------------------------------------------

  it('destroys the previous provider when a new one is registered', () => {
    const first = new SpyProvider();
    const second = new SpyProvider();

    registry.register(first);
    registry.register(second);

    expect(first.destroyed).toBe(true);
    expect(registry.getActive()).toBe(second);
  });

  // -----------------------------------------------------------------------
  // destroy
  // -----------------------------------------------------------------------

  it('destroys the active provider and clears the reference', () => {
    const provider = new SpyProvider();
    registry.register(provider);

    registry.destroy();

    expect(provider.destroyed).toBe(true);
    expect(registry.getActive()).toBeNull();
  });

  // -----------------------------------------------------------------------
  // provider interface
  // -----------------------------------------------------------------------

  it('provider receives render and highlightNode calls', () => {
    const provider = new SpyProvider();
    registry.register(provider);

    const nodes: GraphNode[] = [
      { id: 'a', title: 'Node A', isGhost: false },
      { id: 'b', title: 'Node B', isGhost: true },
    ];
    const edges: GraphEdge[] = [{ source: 'a', target: 'b', displayText: 'link' }];

    const active = registry.getActive()!;
    active.render(nodes, edges);
    active.highlightNode('a');

    expect(provider.renderCalls).toHaveLength(1);
    expect(provider.renderCalls[0].nodes).toBe(nodes);
    expect(provider.renderCalls[0].edges).toBe(edges);
    expect(provider.highlightCalls).toEqual(['a']);
  });
});