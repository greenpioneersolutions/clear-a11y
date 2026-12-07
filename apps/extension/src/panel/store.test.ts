import {
  SCAN_RESULT_SCHEMA_VERSION,
  summarize,
  type Finding,
  type ScanResult,
  type Tier,
} from '@clear-a11y/core';
import { describe, expect, it } from 'vitest';
import {
  RESTART_MESSAGE,
  RESTART_RETRY_MESSAGE,
  STALE_MESSAGE,
  initialState,
  isOwnScanEvent,
  overlayTarget,
  portLostAction,
  reducer,
  selectedFinding,
  sendFailedAction,
  visibleFindings,
  type PanelState,
} from './store.js';

export function finding(
  id: string,
  tier: Tier,
  wcag: string[],
  ruleId = 'static/image-alt',
): Finding {
  return {
    id,
    ruleId,
    wcag,
    tier,
    confidence: 0.9,
    engine: 'engine-static',
    page: { url: 'https://example.com/', state: 'default', viewport: 'desktop' },
    target: { selector: `#${id}` },
    evidence: {},
    message: `Problem ${id}`,
  };
}

function resultOf(findings: Finding[]): ScanResult {
  return {
    schemaVersion: SCAN_RESULT_SCHEMA_VERSION,
    tool: { name: 'clear-a11y', version: '0.0.0' },
    startedAt: '2026-12-06T10:05:00.000Z',
    finishedAt: '2026-12-06T10:05:10.000Z',
    targets: ['https://example.com/'],
    pages: [{ url: 'https://example.com/', viewport: 'desktop', states: ['default'] }],
    findings,
    errors: [],
    summary: summarize(findings),
  };
}

const tab = { id: 1, url: 'https://example.com/', title: 'Example' };
const withTab: PanelState = reducer(initialState, { type: 'tab', tab, interactiveAllowed: false });

describe('reducer', () => {
  it('stores the tab and the interactive opt-in', () => {
    const s = reducer(initialState, { type: 'tab', tab, interactiveAllowed: true });
    expect(s.tab).toEqual(tab);
    expect(s.interactiveAllowed).toBe(true);
    expect(
      reducer(s, { type: 'tab', tab: undefined, interactiveAllowed: false }).tab,
    ).toBeUndefined();
  });

  it('applies connection events and clears optional fields that are absent', () => {
    const ready = reducer(initialState, {
      type: 'connection',
      connection: 'ready',
      mode: 'local',
      port: 7400,
      bridgeVersion: '1.2.3',
      aiProvider: 'none',
    });
    expect(ready).toMatchObject({
      connection: 'ready',
      mode: 'local',
      port: 7400,
      bridgeVersion: '1.2.3',
      aiProvider: 'none',
    });
    const error = reducer(ready, {
      type: 'connection',
      connection: 'error',
      mode: 'solo',
      port: 7400,
      message: 'nope',
    });
    expect(error.connectionMessage).toBe('nope');
    expect(error.bridgeVersion).toBeUndefined();
  });

  it('moves the mode to solo when the connection is off', () => {
    const local = reducer(initialState, {
      type: 'connection',
      connection: 'ready',
      mode: 'local',
      port: 7341,
    });
    const off = reducer(local, {
      type: 'connection',
      connection: 'off',
      mode: 'local',
      port: 7341,
    });
    expect(off.mode).toBe('solo');
  });

  it('keeps a pairing error until pairing succeeds or the state leaves pair-required', () => {
    const asked = reducer(initialState, {
      type: 'connection',
      connection: 'pair-required',
      mode: 'solo',
      port: 7341,
    });
    const failed = reducer(asked, { type: 'pair-result', ok: false, message: 'Wrong code' });
    expect(failed.pairMessage).toBe('Wrong code');
    expect(reducer(failed, { type: 'pair-result', ok: false }).pairMessage).toMatch(/not right/);
    expect(reducer(failed, { type: 'pair-result', ok: true }).pairMessage).toBeUndefined();
    const ready = reducer(failed, {
      type: 'connection',
      connection: 'ready',
      mode: 'local',
      port: 7341,
    });
    expect(ready.pairMessage).toBeUndefined();
  });

  it('scan-started resets selection, error and overlay message, and records the scanned url', () => {
    const s: PanelState = {
      ...withTab,
      selectedId: 'a',
      overlayMessage: 'x',
      scan: { status: 'error', error: 'boom' },
    };
    const next = reducer(s, { type: 'scan-started' });
    expect(next.scan.status).toBe('running');
    expect(next.scan.error).toBeUndefined();
    expect(next.scan.scannedUrl).toBe(tab.url);
    expect(next.selectedId).toBeUndefined();
    expect(next.overlayMessage).toBeUndefined();
  });

  it('tracks progress, result, and error', () => {
    let s = reducer(withTab, { type: 'scan-started' });
    s = reducer(s, { type: 'scan-progress', message: 'Checking' });
    expect(s.scan.progress).toBe('Checking');
    const result = resultOf([finding('a', 'violation', ['1.1.1'])]);
    s = reducer(s, { type: 'scan-result', result, html: '<html></html>', savedTo: '/tmp/x' });
    expect(s.scan).toMatchObject({
      status: 'done',
      result,
      html: '<html></html>',
      savedTo: '/tmp/x',
      scannedUrl: tab.url,
    });
    s = reducer(s, { type: 'scan-error', message: 'Failed' });
    expect(s.scan).toMatchObject({ status: 'error', error: 'Failed' });
  });

  it('marks a result stale, but keeps it, when the tab URL changes', () => {
    let s = reducer(withTab, { type: 'scan-started' });
    const result = resultOf([finding('a', 'violation', ['1.1.1'])]);
    s = reducer(s, { type: 'scan-result', result });
    const same = reducer(s, {
      type: 'tab',
      tab: { ...tab, title: 'Renamed' },
      interactiveAllowed: false,
    });
    expect(same.scan.progress).toBeUndefined();
    const moved = reducer(s, {
      type: 'tab',
      tab: { ...tab, url: 'https://example.com/other' },
      interactiveAllowed: false,
    });
    expect(moved.scan.progress).toBe(STALE_MESSAGE);
    expect(moved.scan.result).toBe(result);
    expect(moved.scan.status).toBe('done');
  });

  it('does not mark an idle panel stale', () => {
    const s = reducer(withTab, {
      type: 'tab',
      tab: { ...tab, url: 'https://other.test/' },
      interactiveAllowed: false,
    });
    expect(s.scan.progress).toBeUndefined();
  });

  it('stores overlay errors', () => {
    expect(
      reducer(initialState, { type: 'overlay-error', message: 'Could not find it' }).overlayMessage,
    ).toBe('Could not find it');
  });

  it('records the scanned tab and keeps it through the result and an error', () => {
    const started = reducer(withTab, { type: 'scan-started' });
    expect(started.scan.tabId).toBe(tab.id);
    const done = reducer(started, { type: 'scan-result', result: resultOf([]) });
    expect(done.scan).toMatchObject({ tabId: tab.id, scannedUrl: tab.url });
    const failed = reducer(started, { type: 'scan-error', message: 'Failed' });
    expect(failed.scan).toMatchObject({ tabId: tab.id, scannedUrl: tab.url });
  });

  it('applies scan events tagged with the tab of its own running scan', () => {
    let s = reducer(withTab, { type: 'scan-started' });
    s = reducer(s, { type: 'scan-progress', message: 'Running checks', tabId: tab.id });
    expect(s.scan.progress).toBe('Running checks');
    const result = resultOf([finding('a', 'violation', ['1.1.1'])]);
    s = reducer(s, { type: 'scan-result', result, tabId: tab.id });
    expect(s.scan).toMatchObject({ status: 'done', result, tabId: tab.id });
  });

  it("ignores scan events for another panel's tab", () => {
    const running = reducer(withTab, { type: 'scan-started' });
    const otherTab = tab.id + 1;
    expect(reducer(running, { type: 'scan-progress', message: 'Not mine', tabId: otherTab })).toBe(
      running,
    );
    expect(reducer(running, { type: 'scan-result', result: resultOf([]), tabId: otherTab })).toBe(
      running,
    );
    // For example "A scan is already running" sent for another window's Scan click.
    expect(reducer(running, { type: 'scan-error', message: 'Busy', tabId: otherTab })).toBe(
      running,
    );
  });

  it('ignores tagged scan events when this panel has no scan running', () => {
    const idle = withTab;
    expect(reducer(idle, { type: 'scan-result', result: resultOf([]), tabId: tab.id })).toBe(idle);
    const done = reducer(reducer(withTab, { type: 'scan-started' }), {
      type: 'scan-result',
      result: resultOf([]),
      tabId: tab.id,
    });
    // Another window scanned the same tab again: this panel keeps its own result.
    expect(reducer(done, { type: 'scan-error', message: 'Other', tabId: tab.id })).toBe(done);
  });

  it('keeps its scan when the user switches tabs while it runs', () => {
    let s = reducer(withTab, { type: 'scan-started' });
    s = reducer(s, {
      type: 'tab',
      tab: { id: 2, url: 'https://other.test/', title: 'Other' },
      interactiveAllowed: false,
    });
    s = reducer(s, { type: 'scan-result', result: resultOf([]), tabId: tab.id });
    expect(s.scan.status).toBe('done');
  });

  it('isOwnScanEvent always accepts untagged events the panel makes itself', () => {
    expect(isOwnScanEvent(initialState, { type: 'scan-error', message: 'Lost' })).toBe(true);
    expect(isOwnScanEvent(initialState, { type: 'scan-error', message: 'x', tabId: 1 })).toBe(
      false,
    );
  });

  it('stores a notice without touching the scan, and clears it on a new scan or a new page', () => {
    const done = reducer(reducer(withTab, { type: 'scan-started' }), {
      type: 'scan-result',
      result: resultOf([]),
    });
    const noticed = reducer(done, { type: 'notice', message: 'Allow access.' });
    expect(noticed.notice).toBe('Allow access.');
    expect(noticed.scan).toBe(done.scan);
    expect(reducer(noticed, { type: 'scan-started' }).notice).toBeUndefined();
    // A tab update for the same page (a title change) keeps it; another page drops it.
    expect(
      reducer(noticed, { type: 'tab', tab: { ...tab, title: 'New' }, interactiveAllowed: false })
        .notice,
    ).toBe('Allow access.');
    expect(
      reducer(noticed, {
        type: 'tab',
        tab: { ...tab, url: 'https://example.com/b' },
        interactiveAllowed: false,
      }).notice,
    ).toBeUndefined();
  });

  it('clears an overlay error when another finding is selected or a new overlay action starts', () => {
    const failed = reducer(withTab, { type: 'overlay-error', message: 'Could not find it' });
    expect(reducer(failed, { type: 'select', id: 'b' }).overlayMessage).toBeUndefined();
    expect(reducer(failed, { type: 'clear-overlay-message' }).overlayMessage).toBeUndefined();
  });

  it('selects and filters', () => {
    const result = resultOf([finding('a', 'violation', ['1.1.1'])]);
    let s = reducer(withTab, { type: 'scan-result', result });
    s = reducer(s, { type: 'select', id: 'a' });
    expect(selectedFinding(s)?.id).toBe('a');
    s = reducer(s, { type: 'select', id: undefined });
    expect(s.selectedId).toBeUndefined();
    expect(reducer(s, { type: 'filter', tier: 'likely' }).tierFilter).toBe('likely');
  });
});

describe('overlayTarget', () => {
  const scanned = reducer(reducer(withTab, { type: 'scan-started' }), {
    type: 'scan-result',
    result: resultOf([]),
  });

  it('has no target before a scan', () => {
    expect(overlayTarget(withTab)).toEqual({ tabId: undefined, stale: false });
  });

  it('targets the scanned tab while it shows the scanned page', () => {
    expect(overlayTarget(scanned)).toEqual({ tabId: tab.id, stale: false });
  });

  it('is stale when the panel follows another tab, the URL changed, or there is no tab', () => {
    const otherTab = reducer(scanned, {
      type: 'tab',
      tab: { ...tab, id: 2 },
      interactiveAllowed: false,
    });
    expect(overlayTarget(otherTab)).toEqual({ tabId: tab.id, stale: true });
    const moved = reducer(scanned, {
      type: 'tab',
      tab: { ...tab, url: 'https://example.com/b' },
      interactiveAllowed: false,
    });
    expect(overlayTarget(moved)).toEqual({ tabId: tab.id, stale: true });
    const none = reducer(scanned, { type: 'tab', tab: undefined, interactiveAllowed: false });
    expect(overlayTarget(none).stale).toBe(true);
  });
});

describe('portLostAction', () => {
  it('ends a running scan with the restart message', () => {
    const running = reducer(withTab, { type: 'scan-started' });
    const action = portLostAction(running);
    expect(action).toEqual({ type: 'scan-error', message: RESTART_MESSAGE });
    if (!action) throw new Error('expected an action');
    expect(reducer(running, action).scan.status).toBe('error');
  });

  it('does nothing when no scan is running', () => {
    expect(portLostAction(withTab)).toBeUndefined();
    const done = reducer(reducer(withTab, { type: 'scan-started' }), {
      type: 'scan-result',
      result: resultOf([]),
    });
    expect(portLostAction(done)).toBeUndefined();
  });
});

describe('sendFailedAction', () => {
  it('ends the scan for a scan request', () => {
    expect(sendFailedAction({ type: 'scan', tabId: 1, interactive: false })).toEqual({
      type: 'scan-error',
      message: RESTART_MESSAGE,
    });
  });

  it('only notices for other requests, so existing results stay', () => {
    expect(sendFailedAction({ type: 'clear-overlay', tabId: 1 })).toEqual({
      type: 'notice',
      message: RESTART_RETRY_MESSAGE,
    });
  });
});

describe('visibleFindings', () => {
  const findings = [
    finding('nr', 'needs-review', ['1.1.1']),
    finding('l2', 'likely', ['2.4.7']),
    finding('v10', 'violation', ['1.4.10']),
    finding('v9', 'violation', ['1.4.9']),
    finding('l1', 'likely', ['1.3.1']),
  ];
  const state: PanelState = reducer(initialState, {
    type: 'scan-result',
    result: resultOf(findings),
  });

  it('sorts by tier, then success criterion numerically', () => {
    expect(visibleFindings(state).map((f) => f.id)).toEqual(['v9', 'v10', 'l1', 'l2', 'nr']);
  });

  it('filters by tier', () => {
    expect(visibleFindings({ ...state, tierFilter: 'likely' }).map((f) => f.id)).toEqual([
      'l1',
      'l2',
    ]);
    expect(visibleFindings({ ...state, tierFilter: 'needs-review' }).map((f) => f.id)).toEqual([
      'nr',
    ]);
  });

  it('returns an empty list before any scan, and does not reorder the stored result', () => {
    expect(visibleFindings(initialState)).toEqual([]);
    visibleFindings(state);
    expect(state.scan.result?.findings.map((f) => f.id)).toEqual(['nr', 'l2', 'v10', 'v9', 'l1']);
  });
});
