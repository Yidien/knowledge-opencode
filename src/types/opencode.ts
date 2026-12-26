/**
 * OpenCodeProject: a project created from a knowledge note.
 */
export interface OpenCodeProject {
  id: string;
  noteId: string;
  sessionId: string;
  status: 'created' | 'planning' | 'building' | 'reviewing' | 'done';
  planPath?: string;
  createdAt: string;
}

/**
 * SyncStatus: current synchronization progress.
 */
export interface SyncStatus {
  progress: number;
  message: string;
  lastSync: string;
}

/**
 * Creates an OpenCodeProject with the given data.
 */
export function createOpenCodeProject(data: {
  id: string;
  noteId: string;
  sessionId: string;
  planPath?: string;
}): OpenCodeProject {
  return {
    id: data.id,
    noteId: data.noteId,
    sessionId: data.sessionId,
    status: 'created',
    planPath: data.planPath,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Creates a SyncStatus with the given progress info.
 */
export function createSyncStatus(progress: number, message: string): SyncStatus {
  return {
    progress,
    message,
    lastSync: new Date().toISOString(),
  };
}