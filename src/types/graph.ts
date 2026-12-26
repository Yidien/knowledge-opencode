/**
 * GraphNode: a single node in the link graph.
 */
export interface GraphNode {
  id: string;
  title: string;
  isGhost: boolean;
  filePath?: string;
}

/**
 * GraphEdge: a directed edge between two nodes.
 */
export interface GraphEdge {
  source: string;
  target: string;
  displayText?: string;
}

/**
 * Backlink: an inbound link referencing a node.
 */
export interface Backlink {
  source: string;
  context: string;
}

/**
 * LinkGraph: the complete graph representation of wiki links.
 */
export interface LinkGraph {
  nodes: Map<string, GraphNode>;
  edges: Map<string, GraphEdge>;
  inboundLinks: Map<string, Backlink[]>;
}