import { describe, it, expect, beforeEach } from 'vitest';
import { LinkGraph } from '../linkGraph';
import { WikiLink } from '../wikiParser';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeLink(
  target: string,
  displayText?: string,
  source = 'test.md',
): WikiLink {
  return {
    source,
    target,
    displayText: displayText ?? target,
    lineNumber: 1,
  };
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

describe('LinkGraph', () => {
  let graph: LinkGraph;

  beforeEach(() => {
    graph = new LinkGraph();
  });

  // ---- 1. addNote creates forward links correctly -------------------------

  it('addNote creates forward links correctly', () => {
    graph.addNote('note-a', [makeLink('note-b'), makeLink('note-c')]);

    const outbound = graph.getOutboundLinks('note-a');
    expect(outbound).toHaveLength(2);
    expect(outbound[0].target).toBe('note-b');
    expect(outbound[1].target).toBe('note-c');
  });

  // ---- 2. getOutboundLinks returns correct target list --------------------

  it('getOutboundLinks returns correct target list', () => {
    graph.addNote('note-a', [
      makeLink('note-b', 'see b'),
      makeLink('note-c', 'see c'),
    ]);

    const links = graph.getOutboundLinks('note-a');
    expect(links.map((l) => l.target)).toEqual(['note-b', 'note-c']);
    expect(links.map((l) => l.displayText)).toEqual(['see b', 'see c']);
  });

  // ---- 3. getBacklinks returns correct sources ----------------------------

  it('getBacklinks returns correct sources', () => {
    graph.addNote('note-a', [makeLink('target')]);
    graph.addNote('note-b', [makeLink('target')]);

    const backlinks = graph.getBacklinks('target');
    expect(backlinks).toHaveLength(2);
    expect(backlinks.map((b) => b.source).sort()).toEqual(['note-a', 'note-b']);
  });

  // ---- 4. Ghost nodes tracked for non-existent targets --------------------

  it('tracks ghost nodes for non-existent targets', () => {
    graph.addNote('note-a', [makeLink('ghost-page')]);

    const ghosts = graph.getGhosts();
    expect(ghosts).toHaveLength(1);
    expect(ghosts[0].id).toBe('ghost-page');
    expect(ghosts[0].isGhost).toBe(true);
  });

  // ---- 5. removeNote removes all outbound links ---------------------------

  it('removeNote removes all outbound links', () => {
    graph.addNote('note-a', [makeLink('note-b')]);
    graph.addNote('note-b', [makeLink('note-a')]);

    graph.removeNote('note-a');

    // note-a's outbound links should be gone
    expect(graph.getOutboundLinks('note-a')).toHaveLength(0);

    // note-b's links should remain untouched
    expect(graph.getOutboundLinks('note-b')).toHaveLength(1);

    // note-a was removed but note-b still links to it → becomes a ghost
    const ghosts = graph.getGhosts();
    const ghostIds = ghosts.map((g) => g.id);
    expect(ghostIds).toContain('note-a');
  });

  // ---- 6. updateNote replaces old links with new --------------------------

  it('updateNote replaces old links with new', () => {
    graph.addNote('note-a', [makeLink('old-target')]);
    graph.updateNote('note-a', [makeLink('new-target')]);

    const links = graph.getOutboundLinks('note-a');
    expect(links).toHaveLength(1);
    expect(links[0].target).toBe('new-target');
  });

  // ---- 7. Multiple notes linking to same target (accumulated backlinks) ---

  it('accumulates backlinks from multiple sources', () => {
    graph.addNote('src-1', [makeLink('common')]);
    graph.addNote('src-2', [makeLink('common')]);
    graph.addNote('src-3', [makeLink('common')]);

    const backlinks = graph.getBacklinks('common');
    expect(backlinks).toHaveLength(3);
    expect(backlinks.map((b) => b.source).sort()).toEqual([
      'src-1',
      'src-2',
      'src-3',
    ]);
  });

  // ---- 8. Circular links handled (A→B→A) ----------------------------------

  it('handles circular links A→B→A', () => {
    graph.addNote('note-a', [makeLink('note-b')]);
    graph.addNote('note-b', [makeLink('note-a')]);

    // A's outbound should contain B
    expect(graph.getOutboundLinks('note-a').map((l) => l.target)).toContain(
      'note-b',
    );
    // B's outbound should contain A
    expect(graph.getOutboundLinks('note-b').map((l) => l.target)).toContain(
      'note-a',
    );

    // A's backlinks should include B
    expect(graph.getBacklinks('note-a').map((b) => b.source)).toContain(
      'note-b',
    );

    // Stats should be correct
    const stats = graph.getStats();
    expect(stats.nodes).toBe(2);
    expect(stats.edges).toBe(2);
    expect(stats.ghosts).toBe(0);
  });

  // ---- 9. Self-link (A→A) tracked -----------------------------------------

  it('tracks a self-link A→A', () => {
    graph.addNote('note-a', [makeLink('note-a')]);

    const outbound = graph.getOutboundLinks('note-a');
    expect(outbound).toHaveLength(1);
    expect(outbound[0].target).toBe('note-a');

    const backlinks = graph.getBacklinks('note-a');
    expect(backlinks).toHaveLength(1);
    expect(backlinks[0].source).toBe('note-a');

    const stats = graph.getStats();
    expect(stats.nodes).toBe(1);
    expect(stats.edges).toBe(1);
  });

  // ---- 10. Orphans: notes with zero links in/out --------------------------

  it('identifies orphan notes (zero in/out links)', () => {
    graph.addNote('loner', []);
    graph.addNote('connected', [makeLink('other')]);
    graph.addNote('other', []);

    const orphans = graph.getOrphans();
    const orphanIds = orphans.map((n) => n.id);

    // 'loner' has no inbound and no outbound → orphan
    expect(orphanIds).toContain('loner');
    // 'other' has inbound from 'connected' → not orphan
    expect(orphanIds).not.toContain('other');
    // 'connected' has outbound → not orphan
    expect(orphanIds).not.toContain('connected');
  });

  // ---- 11. Sinks: notes with only inbound links ---------------------------

  it('identifies sink nodes (only inbound links)', () => {
    graph.addNote('producer', [makeLink('consumer')]);
    // consumer has no outgoing links
    graph.addNote('consumer', []);

    const sinks = graph.getSinks();
    const sinkIds = sinks.map((n) => n.id);

    expect(sinkIds).toContain('consumer');
    expect(sinkIds).not.toContain('producer');
  });

  // ---- 12. getStats returns accurate counts -------------------------------

  it('getStats returns accurate counts', () => {
    graph.addNote('note-a', [makeLink('note-b'), makeLink('ghost-1')]);
    graph.addNote('note-b', [makeLink('note-a'), makeLink('ghost-2')]);

    const stats = graph.getStats();
    expect(stats.nodes).toBe(4); // a, b, ghost-1, ghost-2
    expect(stats.edges).toBe(4); // a→b, a→ghost-1, b→a, b→ghost-2
    expect(stats.ghosts).toBe(2);
    expect(stats.realNotes).toBe(2);
  });

  // ---- 13. clear resets everything ----------------------------------------

  it('clear resets the graph to empty', () => {
    graph.addNote('a', [makeLink('b')]);
    graph.addNote('b', [makeLink('a')]);
    expect(graph.getStats().nodes).toBeGreaterThan(0);

    graph.clear();

    expect(graph.getStats()).toEqual({
      nodes: 0,
      edges: 0,
      ghosts: 0,
      realNotes: 0,
    });
  });

  // ---- 14. hasNode for real vs ghost notes ---------------------------------

  it('hasNode only returns true for real (non-ghost) notes', () => {
    graph.addNote('real-note', [makeLink('ghost-note')]);

    expect(graph.hasNode('real-note')).toBe(true);
    expect(graph.hasNode('ghost-note')).toBe(false);
  });

  // ---- 15. getOutboundLinks for non-existent note returns empty -----------

  it('getOutboundLinks returns empty for non-existent note', () => {
    expect(graph.getOutboundLinks('nowhere')).toEqual([]);
    expect(graph.getBacklinks('nowhere')).toEqual([]);
  });

  // ---- 16. addNote replaces duplicate noteId with new links ---------------

  it('addNote replaces old links when same noteId is added again', () => {
    graph.addNote('note-a', [makeLink('first')]);
    graph.addNote('note-a', [makeLink('second')]);

    const links = graph.getOutboundLinks('note-a');
    expect(links).toHaveLength(1);
    expect(links[0].target).toBe('second');
  });

  // ---- 17. Ghosts cleaned up when their target is no longer referenced ----

  it('removes ghost nodes when the only referencing note is removed', () => {
    graph.addNote('a', [makeLink('ghost')]);
    expect(graph.getGhosts()).toHaveLength(1);

    graph.removeNote('a');
    expect(graph.getGhosts()).toHaveLength(0);
  });

  // ---- 18. Edges include displayText only when different from target ------

  it('edges include displayText only when different from target', () => {
    graph.addNote('a', [makeLink('b', 'See B')]);
    graph.addNote('c', [makeLink('d')]); // no alias → displayText === target

    const edges = graph.getAllEdges();
    const edgeA = edges.find((e) => e.source === 'a')!;
    const edgeC = edges.find((e) => e.source === 'c')!;

    expect(edgeA.displayText).toBe('See B');
    expect(edgeC.displayText).toBeUndefined();
  });
});
