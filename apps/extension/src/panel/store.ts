import { compareSc, compareTiers, type Finding, type ScanResult, type Tier } from '@clear-a11y/core';
import type { Connection, Mode, PanelEvent, TabInfo } from '../shared/messages.js';

export const STALE_MESSAGE = 'The page changed. Scan again to update the results.';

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
  scan: {
    status: 'idle' | 'running' | 'done' | 'error';
    progress?: string;
    result?: ScanResult;
    html?: string;
    savedTo?: string;
    error?: string;
    scannedUrl?: string;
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
  | { type: 'scan-started' };

export function reducer(state: PanelState, action: PanelAction): PanelState {
  switch (action.type) {
    case 'tab': {
      const next: PanelState = { ...state, interactiveAllowed: action.interactiveAllowed };
      if (action.tab) next.tab = action.tab;
      else delete next.tab;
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
        next.pairMessage = action.message ?? 'That code is not right. Check the code in your terminal.';
      return next;
    }
    case 'scan-started': {
      const scan: PanelState['scan'] = { status: 'running', progress: 'Starting the scan.' };
      if (state.tab) scan.scannedUrl = state.tab.url;
      const next: PanelState = { ...state, scan };
      delete next.selectedId;
      delete next.overlayMessage;
      return next;
    }
    case 'scan-progress':
      return { ...state, scan: { ...state.scan, progress: action.message } };
    case 'scan-result': {
      const scan: PanelState['scan'] = { status: 'done', result: action.result };
      if (action.html !== undefined) scan.html = action.html;
      if (action.savedTo !== undefined) scan.savedTo = action.savedTo;
      if (state.scan.scannedUrl !== undefined) scan.scannedUrl = state.scan.scannedUrl;
      return { ...state, scan };
    }
    case 'scan-error': {
      const scan: PanelState['scan'] = { status: 'error', error: action.message };
      if (state.scan.scannedUrl !== undefined) scan.scannedUrl = state.scan.scannedUrl;
      return { ...state, scan };
    }
    case 'overlay-error':
      return { ...state, overlayMessage: action.message };
    case 'select': {
      const next = { ...state };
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
