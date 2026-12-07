import type { FocusStop, ScanResult } from '@clear-a11y/core';

// Panel <-> service worker messages, sent over a `chrome.runtime.connect({ name: 'panel' })` port.

export type Mode = 'solo' | 'local';
export type Connection = 'off' | 'connecting' | 'pair-required' | 'ready' | 'error';
export interface TabInfo {
  id: number;
  url: string;
  title: string;
}

export type PanelRequest =
  | { type: 'init'; tabId?: number } // tabId override (tests, ?tabId=)
  | { type: 'connect'; port: number }
  | { type: 'disconnect' }
  | { type: 'pair'; code: string }
  | { type: 'scan'; tabId: number; interactive: boolean }
  | { type: 'set-interactive'; origin: string; allowed: boolean }
  | { type: 'highlight'; tabId: number; selector: string; label: string }
  | { type: 'focus-path'; tabId: number; stops: FocusStop[] }
  | { type: 'clear-overlay'; tabId: number };

export type PanelEvent =
  | { type: 'tab'; tab: TabInfo | undefined; interactiveAllowed: boolean }
  | {
      type: 'connection';
      connection: Connection;
      mode: Mode;
      port: number;
      bridgeVersion?: string;
      aiProvider?: string;
      message?: string;
    }
  | { type: 'pair-result'; ok: boolean; message?: string }
  /**
   * Scan events go to every open panel. `tabId` is the tab the scan was for; a panel applies the event
   * only to its own scan of that tab. Events the panel makes for itself carry no tabId.
   */
  | { type: 'scan-progress'; message: string; tabId?: number }
  | { type: 'scan-result'; result: ScanResult; html?: string; savedTo?: string; tabId?: number }
  | { type: 'scan-error'; message: string; tabId?: number }
  | { type: 'overlay-error'; message: string }
  /** Something the user should know about this page that is not a scan result (the scan is untouched). */
  | { type: 'notice'; message: string };
