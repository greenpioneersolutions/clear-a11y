import {
  compareSc,
  compareTiers,
  type Finding,
  type ScanResult,
  type Tier,
} from '@clear-a11y/core';
import type { Connection, Mode, PanelEvent, PanelRequest, TabInfo } from '../shared/messages.js';

export const STALE_MESSAGE = 'The page changed. Scan again to update the results.';
/** The panel lost the service worker (Chrome restarted it) and cannot finish or send a scan. */
export const RESTART_MESSAGE = 'The extension restarted. Scan again.';
export const RESTART_RETRY_MESSAGE = 'The extension restarted. Try again.';
export const OVERLAY_STALE_MESSAGE =
  'The page changed since this scan. Scan again to show findings on the page.';

export interface PanelState {
  tab?: TabInfo;
  interactiveAllowed: boolean;
  mode: Mode;
  connection: Connection;
  port: number;
  bridgeVersion?: string;
  aiProvider?: string;
  connectionMessage?: string;
  pairMessage?: string;
  /** A status line about this page that is not a scan result (host access, interactive opt-in). */
  notice?: string;
  scan: {
    status: 'idle' | 'running' | 'done' | 'error';
    progress?: string;
    result?: ScanResult;
    html?: string;
    savedTo?: string;
    error?: string;
    scannedUrl?: string;
    /** The tab the scan ran on; the overlay buttons draw on this tab. */
    tabId?: number;
  };
  tierFilter: Tier | 'all';
  selectedId?: string;
  overlayMessage?: string;
}

export const initialState: PanelState = {
  interactiveAllowed: false,
  mode: 'solo',
  connection: 'off',
  port: 7341,
  scan: { status: 'idle' },
  tierFilter: 'all',
};

export type PanelAction =
  | PanelEvent
  | { type: 'select'; id: string | undefined }
  | { type: 'filter'; tier: Tier | 'all' }
  | { type: 'scan-started' }
  /** An overlay request or a copy: the details status shows the latest action, not an older error. */
  | { type: 'clear-overlay-message' };

/** Keeps what identifies the scanned page (URL and tab) across scan status changes. */
function scannedPage(scan: PanelState['scan']): Pick<PanelState['scan'], 'scannedUrl' | 'tabId'> {
  const page: Pick<PanelState['scan'], 'scannedUrl' | 'tabId'> = {};
  if (scan.scannedUrl !== undefined) page.scannedUrl = scan.scannedUrl;
  if (scan.tabId !== undefined) page.tabId = scan.tabId;
  return page;
}

type ScanEvent = Extract<PanelEvent, { type: 'scan-progress' | 'scan-result' | 'scan-error' }>;

/**
 * The service worker sends scan events to every open panel (one per window). A panel applies one only
 * when it is about the scan this panel started: running, on the same tab. That tab is the panel's tab
 * when the user chose Scan, so switching tabs during a scan does not lose the result. Events without a
 * tabId come from the panel itself (a lost port, a failed send) and always apply.
 */
export function isOwnScanEvent(state: PanelState, event: ScanEvent): boolean {
  if (event.tabId === undefined) return true;
  return state.scan.status === 'running' && state.scan.tabId === event.tabId;
}

export function reducer(state: PanelState, action: PanelAction): PanelState {
  if (
    (action.type === 'scan-progress' ||
      action.type === 'scan-result' ||
      action.type === 'scan-error') &&
    !isOwnScanEvent(state, action)
  ) {
    return state;
  }
  switch (action.type) {
    case 'tab': {
      const next: PanelState = { ...state, interactiveAllowed: action.interactiveAllowed };
      if (action.tab) next.tab = action.tab;
      else delete next.tab;
      // Notices are about one page: drop them when the page changes.
      if (action.tab?.url !== state.tab?.url) delete next.notice;
      const { scannedUrl } = state.scan;
      if (
        state.scan.status === 'done' &&
        scannedUrl !== undefined &&
        action.tab?.url !== scannedUrl
      ) {
        next.scan = { ...state.scan, progress: STALE_MESSAGE };
      }
      return next;
    }
    case 'connection': {
      const mode: Mode = action.connection === 'off' ? 'solo' : action.mode;
      const next: PanelState = {
        ...state,
        connection: action.connection,
        mode,
        port: action.port,
      };
      if (action.bridgeVersion !== undefined) next.bridgeVersion = action.bridgeVersion;
      else delete next.bridgeVersion;
      if (action.aiProvider !== undefined) next.aiProvider = action.aiProvider;
      else delete next.aiProvider;
      if (action.message !== undefined) next.connectionMessage = action.message;
      else delete next.connectionMessage;
      if (action.connection !== 'pair-required') delete next.pairMessage;
      return next;
    }
    case 'pair-result': {
      const next = { ...state };
      if (action.ok) delete next.pairMessage;
      else
        next.pairMessage =
          action.message ?? 'That code is not right. Check the code in your terminal.';
      return next;
    }
    case 'scan-started': {
      const scan: PanelState['scan'] = { status: 'running', progress: 'Starting the scan.' };
      if (state.tab) {
        scan.scannedUrl = state.tab.url;
        scan.tabId = state.tab.id;
      }
      const next: PanelState = { ...state, scan };
      delete next.selectedId;
      delete next.overlayMessage;
      delete next.notice;
      return next;
    }
    case 'scan-progress':
      return { ...state, scan: { ...state.scan, progress: action.message } };
    case 'scan-result': {
      const scan: PanelState['scan'] = {
        status: 'done',
        result: action.result,
        ...scannedPage(state.scan),
      };
      if (action.html !== undefined) scan.html = action.html;
      if (action.savedTo !== undefined) scan.savedTo = action.savedTo;
      return { ...state, scan };
    }
    case 'scan-error': {
      const scan: PanelState['scan'] = {
        status: 'error',
        error: action.message,
        ...scannedPage(state.scan),
      };
      return { ...state, scan };
    }
    case 'overlay-error':
      return { ...state, overlayMessage: action.message };
    case 'notice':
      return { ...state, notice: action.message };
    case 'clear-overlay-message': {
      const next = { ...state };
      delete next.overlayMessage;
      return next;
    }
    case 'select': {
      const next = { ...state };
      // An overlay error was about the previous finding.
      delete next.overlayMessage;
      if (action.id === undefined) delete next.selectedId;
      else next.selectedId = action.id;
      return next;
    }
    case 'filter':
      return { ...state, tierFilter: action.tier };
  }
}

/** Findings for the current tier filter: violations first, then by WCAG success criterion. */
export function visibleFindings(state: PanelState): Finding[] {
  const all = state.scan.result?.findings ?? [];
  return all
    .filter((f) => state.tierFilter === 'all' || f.tier === state.tierFilter)
    .sort(
      (a, b) =>
        compareTiers(a.tier, b.tier) ||
        compareSc(a.wcag[0] ?? '9.9.9', b.wcag[0] ?? '9.9.9') ||
        a.ruleId.localeCompare(b.ruleId),
    );
}

export function selectedFinding(state: PanelState): Finding | undefined {
  return state.scan.result?.findings.find((f) => f.id === state.selectedId);
}

/**
 * Where the overlay buttons draw: the tab the scan ran on. `stale` when the panel's tab or its URL is
 * no longer the scanned page, so drawing would point at the wrong elements.
 */
export function overlayTarget(state: PanelState): { tabId: number | undefined; stale: boolean } {
  const { tabId, scannedUrl } = state.scan;
  if (tabId === undefined) return { tabId: undefined, stale: false };
  const stale = !state.tab || state.tab.id !== tabId || state.tab.url !== scannedUrl;
  return { tabId, stale };
}

/** What to do when the port to the service worker drops: a running scan can no longer finish. */
export function portLostAction(state: PanelState): PanelAction | undefined {
  return state.scan.status === 'running'
    ? { type: 'scan-error', message: RESTART_MESSAGE }
    : undefined;
}

/** What to show when a request could not reach the service worker even after reconnecting. */
export function sendFailedAction(request: PanelRequest): PanelAction {
  // Only a scan request has a running scan to end; scan-error for anything else would drop the results.
  return request.type === 'scan'
    ? { type: 'scan-error', message: RESTART_MESSAGE }
    : { type: 'notice', message: RESTART_RETRY_MESSAGE };
}
