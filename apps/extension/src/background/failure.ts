import type { PanelEvent, PanelRequest } from '../shared/messages.js';
import type { ConnectionEvent } from './bridge-client.js';

/**
 * The event to send a panel when handling its request threw. Only a scan request ends the scan; other
 * failures say what went wrong where that request's answer would appear, and leave the results alone.
 */
export function failureEvent(
  request: PanelRequest,
  message: string,
  connection: ConnectionEvent,
): PanelEvent {
  switch (request.type) {
    case 'scan':
      return { type: 'scan-error', message, tabId: request.tabId };
    case 'connect':
      return {
        type: 'connection',
        connection: 'error',
        mode: 'solo',
        port: connection.port,
        message,
      };
    case 'pair':
      return { type: 'pair-result', ok: false, message };
    case 'highlight':
    case 'focus-path':
    case 'clear-overlay':
      return { type: 'overlay-error', message };
    case 'set-interactive':
      return {
        type: 'notice',
        message: `Could not change interactive checks for this site. ${message}`,
      };
    case 'init':
    case 'disconnect':
      return { type: 'notice', message };
  }
}
