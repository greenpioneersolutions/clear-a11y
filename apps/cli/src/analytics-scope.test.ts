import { describe, expect, it } from 'vitest';
import { cliScanScope } from './analytics-scope.js';

describe('cliScanScope', () => {
  it('is full for a plain repo scan', () => {
    expect(cliScanScope({ kind: 'repo' }, {})).toBe('full');
  });

  it('is partial for a URL scan, with or without flags', () => {
    expect(cliScanScope({ kind: 'url' }, {})).toBe('partial');
    expect(cliScanScope({ kind: 'url' }, { routes: '/a' })).toBe('partial');
  });

  it.each([
    ['changed', { changed: true }],
    ['since', { since: 'main' }],
    ['routes', { routes: 'routes.json' }],
    ['maxStories', { maxStories: 5 }],
    ['previous', { previous: 'report.json' }],
    ['engines', { engines: ['static'] }],
  ])('is partial for a repo scan with %s', (_name, flags) => {
    expect(cliScanScope({ kind: 'repo' }, flags)).toBe('partial');
  });

  it('is partial when the story limit was hit without --max-stories', () => {
    expect(cliScanScope({ kind: 'repo' }, { storiesCapped: true })).toBe('partial');
  });

  it('is full when the story limit was not hit', () => {
    expect(cliScanScope({ kind: 'repo' }, { storiesCapped: false })).toBe('full');
  });

  it('ignores unset narrowing flags', () => {
    expect(cliScanScope({ kind: 'repo' }, { changed: undefined, since: false })).toBe('full');
  });

  it('treats an empty --engines list as not narrowing', () => {
    expect(cliScanScope({ kind: 'repo' }, { engines: [] })).toBe('full');
  });
});
