import { WikiLink } from './wikiParser';
import { Backlink, GraphNode, GraphEdge } from '../types/graph';

/**
 * LinkGraph: in-memory directed graph of wiki links.
 *
 * Maintains:
 * - Forward index (outgoing links per note)
 * - Backlinks computed by inverting the forward index
 * - Ghost nodes (targets referenced by links but not added as real notes)
 *
 * Supports incremental add / remove / update of notes.
 */
export class LinkGraph {
  private readonly forwardLinks = new Map<string, WikiLink[]>();
  private readonly knownNoteIds = new Set<string>();
  private readonly noteTitles = new Map<string, string>();

  constructor() {}

  // ---------------------------------------------------------------------------
  // Mutators
  // ---------------------------------------------------------------------------

  /**
   * Add a note's parsed wiki links to the graph.
   * If `noteId` already exists its old links are replaced.
   */
  addNote(noteId: string, links: WikiLink[], noteTitle?: string): void {
    this.knownNoteIds.add(noteId);
    if (noteTitle !== undefined) {
      this.noteTitles.set(noteId, noteTitle);
    }
    // Always store a snapshot so the caller's array mutations don't affect us
    this.forwardLinks.set(noteId, [...links]);
  }

  /**
   * Remove a note and all its outgoing links.
   * If other notes still link to this note it becomes a ghost node.
   */
  removeNote(noteId: string): void {
    this.knownNoteIds.delete(noteId);
    this.noteTitles.delete(noteId);
    this.forwardLinks.delete(noteId);
  }

  /**
   * Update a note – removes old links then adds new ones.
   */
  updateNote(noteId: string, newLinks: WikiLink[], noteTitle?: string): void {
    // removeNote then addNote so we always end with fresh data
    this.removeNote(noteId);
    this.addNote(noteId, newLinks, noteTitle);
  }

  // ---------------------------------------------------------------------------
  // Queries
  // ---------------------------------------------------------------------------

  /** Get links that point **from** a note. */
  getOutboundLinks(noteId: string): WikiLink[] {
    return this.forwardLinks.get(noteId) ?? [];
  }

  /** Get links that point **to** a note (backlinks). */
  getBacklinks(noteId: string): Backlink[] {
    const result: Backlink[] = [];
    for (const [source, links] of this.forwardLinks) {
      for (const link of links) {
        if (link.target === noteId) {
          result.push({ source, context: link.displayText });
        }
      }
    }
    return result;
  }

  /** Get all ghost nodes (non-existent pages that are linked to). */
  getGhosts(): GraphNode[] {
    return this.getAllNodes().filter((n) => n.isGhost);
  }

  /** Get every node in the graph (real notes + ghosts). */
  getAllNodes(): GraphNode[] {
    const nodeMap = new Map<string, GraphNode>();

    // Real nodes
    for (const id of this.knownNoteIds) {
      nodeMap.set(id, {
        id,
        title: this.noteTitles.get(id) ?? id,
        isGhost: false,
      });
    }

    // Ghost nodes – targets referenced anywhere that aren't real notes
    for (const [, links] of this.forwardLinks) {
      for (const link of links) {
        if (!this.knownNoteIds.has(link.target) && !nodeMap.has(link.target)) {
          nodeMap.set(link.target, {
            id: link.target,
            title: link.displayText || link.target,
            isGhost: true,
          });
        }
      }
    }

    return Array.from(nodeMap.values());
  }

  /** Get all edges (directed source → target). */
  getAllEdges(): GraphEdge[] {
    const edges: GraphEdge[] = [];
    for (const [source, links] of this.forwardLinks) {
      for (const link of links) {
        edges.push({
          source,
          target: link.target,
          displayText:
            link.displayText !== link.target ? link.displayText : undefined,
        });
      }
    }
    return edges;
  }

  /** Check if a node exists as a real (non-ghost) note. */
  hasNode(noteId: string): boolean {
    return this.knownNoteIds.has(noteId);
  }

  /** Get the stored title for a note, or undefined if not tracked. */
  getNodeTitle(noteId: string): string | undefined {
    return this.noteTitles.get(noteId);
  }

  /** Notes with zero incoming AND zero outgoing links. */
  getOrphans(): GraphNode[] {
    return this.getAllNodes()
      .filter((n) => !n.isGhost)
      .filter((n) => {
        const out = this.getOutboundLinks(n.id);
        const inc = this.getBacklinks(n.id);
        return out.length === 0 && inc.length === 0;
      });
  }

  /** Notes that only have inbound links (no outbound links). */
  getSinks(): GraphNode[] {
    return this.getAllNodes()
      .filter((n) => !n.isGhost)
      .filter((n) => {
        const out = this.getOutboundLinks(n.id);
        const inc = this.getBacklinks(n.id);
        return out.length === 0 && inc.length > 0;
      });
  }

  /** Aggregate counts. */
  getStats(): { nodes: number; edges: number; ghosts: number; realNotes: number } {
    const allNodes = this.getAllNodes();
    const ghostCount = allNodes.filter((n) => n.isGhost).length;
    return {
      nodes: allNodes.length,
      edges: this.getAllEdges().length,
      ghosts: ghostCount,
      realNotes: this.knownNoteIds.size,
    };
  }

  /** Reset the entire graph. */
  clear(): void {
    this.forwardLinks.clear();
    this.knownNoteIds.clear();
    this.noteTitles.clear();
  }
}
