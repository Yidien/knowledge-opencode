/**
 * WebviewMessageType: all message types exchanged with the webview panel.
 */
export enum WebviewMessageType {
  SEND_PROMPT = 'SEND_PROMPT',
  STREAM_CHUNK = 'STREAM_CHUNK',
  SEARCH_QUERY = 'SEARCH_QUERY',
  SEARCH_RESULTS = 'SEARCH_RESULTS',
  SYNC_STATUS = 'SYNC_STATUS',
  NAVIGATE = 'NAVIGATE',
  BACKLINK_DATA = 'BACKLINK_DATA',
  CREATE_NOTE = 'CREATE_NOTE',
  CONVERSATION_SAVE = 'CONVERSATION_SAVE',
  ERROR = 'ERROR',
}

/**
 * WebviewMessage: a message sent to or from the webview panel.
 */
export interface WebviewMessage {
  type: WebviewMessageType;
  payload: any;
  id: string;
}