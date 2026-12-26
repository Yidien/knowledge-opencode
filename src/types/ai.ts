/**
 * AIMessage: a single message in an AI conversation.
 */
export interface AIMessage {
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

/**
 * AIConversation: a full conversation between user and AI for a note.
 */
export interface AIConversation {
  id: string;
  noteId: string;
  messages: AIMessage[];
  model: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Creates an AIConversation with an optional initial message.
 */
export function createConversation(data: {
  id: string;
  noteId: string;
  model?: string;
  initialMessage?: string;
}): AIConversation {
  const now = new Date().toISOString();
  const messages: AIMessage[] = data.initialMessage
    ? [
        {
          role: 'user',
          content: data.initialMessage,
          timestamp: now,
        },
      ]
    : [];
  return {
    id: data.id,
    noteId: data.noteId,
    messages,
    model: data.model ?? 'default',
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Creates a single AIMessage.
 */
export function createMessage(role: 'user' | 'assistant', content: string): AIMessage {
  return {
    role,
    content,
    timestamp: new Date().toISOString(),
  };
}