import { describe, expect, it } from 'vitest';
import type { ConnectionEvent } from './bridge-client.js';
import { failureEvent } from './failure.js';

const READY: ConnectionEvent = {
  type: 'connection',
  connection: 'ready',
  mode: 'local',
  port: 7341,
  bridgeVersion: '0.1.0',
};

describe('failureEvent', () => {
  it('ends the scan only for a scan request', () => {
    expect(failureEvent({ type: 'scan', tabId: 1, interactive: false }, 'Boom', READY)).toEqual({
      type: 'scan-error',
      message: 'Boom',
      tabId: 1,
    });
  });

  it('reports a failed connect as a connection error in Solo mode', () => {
    expect(failureEvent({ type: 'connect', port: 7400 }, 'Boom', READY)).toEqual({
      type: 'connection',
      connection: 'error',
      mode: 'solo',
      port: 7341,
      message: 'Boom',
    });
  });

  it('reports a failed pair as a failed pair-result', () => {
    expect(failureEvent({ type: 'pair', code: 'ABCD' }, 'Boom', READY)).toEqual({
      type: 'pair-result',
      ok: false,
      message: 'Boom',
    });
  });

  it('reports overlay failures next to the overlay buttons', () => {
    expect(failureEvent({ type: 'clear-overlay', tabId: 1 }, 'Boom', READY)).toEqual({
      type: 'overlay-error',
      message: 'Boom',
    });
    expect(failureEvent({ type: 'focus-path', tabId: 1, stops: [] }, 'Boom', READY).type).toBe(
      'overlay-error',
    );
    expect(
      failureEvent({ type: 'highlight', tabId: 1, selector: 'a', label: 'x' }, 'Boom', READY).type,
    ).toBe('overlay-error');
  });

  it('reports a failed interactive opt-in, init or disconnect as a notice', () => {
    expect(
      failureEvent(
        { type: 'set-interactive', origin: 'https://a.test', allowed: true },
        'Boom',
        READY,
      ),
    ).toEqual({
      type: 'notice',
      message: 'Could not change interactive checks for this site. Boom',
    });
    expect(failureEvent({ type: 'init' }, 'Boom', READY)).toEqual({
      type: 'notice',
      message: 'Boom',
    });
    expect(failureEvent({ type: 'disconnect' }, 'Boom', READY)).toEqual({
      type: 'notice',
      message: 'Boom',
    });
  });
});
