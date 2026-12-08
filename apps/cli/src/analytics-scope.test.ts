import { describe, expect, it } from 'vitest';
import { cliNarrowing, cliScanScope } from './analytics-scope.js';

describe('cliScanScope', () => {
  it('is full and not narrowed for a plain repo scan', () => {
    expect(cliScanScope({ kind: 'repo' }, {})).toEqual({ scope: 'full' });
  });

  it('is partial for an app scan, which checks only the listed screens', () => {
    expect(cliScanScope({ kind: 'app' }, {})).toEqual({ scope: 'partial' });
  });

  it('is partial for a URL scan, with or without flags', () => {
    expect(cliScanScope({ kind: 'url' }, {})).toEqual({ scope: 'partial' });
    expect(cliScanScope({ kind: 'url' }, { routes: '/a' })).toEqual({
      scope: 'partial',
      narrowed: 'pages',
    });
  });

  it.each([
    ['changed', { changed: true }],
    ['since', { since: 'main' }],
    ['routes', { routes: 'routes.json' }],
    ['maxStories', { maxStories: 5 }],
    ['previous', { previous: 'report.json' }],
  ])('is partial and page-narrowed for a repo scan with %s', (_name, flags) => {
    expect(cliScanScope({ kind: 'repo' }, flags)).toEqual({ scope: 'partial', narrowed: 'pages' });
  });

  it('is partial and engine-narrowed with --engines, on any target', () => {
    for (const kind of ['repo', 'url'] as const) {
      expect(cliScanScope({ kind }, { engines: ['static'] })).toEqual({
        scope: 'partial',
        narrowed: 'engines',
      });
    }
  });

  it('is partial when the story limit was hit without --max-stories', () => {
    expect(cliScanScope({ kind: 'repo' }, { storiesCapped: true })).toEqual({
      scope: 'partial',
      narrowed: 'pages',
    });
  });

  it('is page-narrowed when a crawl hit its page limit', () => {
    expect(cliScanScope({ kind: 'url' }, { pagesCapped: true })).toEqual({
      scope: 'partial',
      narrowed: 'pages',
    });
  });

  it.each([
    ['lint only (no stories and no --boot pages)', { lintOnly: true }],
    ['a runtime time budget that ran out', { budgetExhausted: true }],
    ['a --boot crawl that reached crawl.maxPages', { bootCrawlCapped: true }],
    ['a runtime layer that failed partway through', { runtimeFailed: true }],
    ['a repo.storyFilter that chose the stories', { storyFiltered: true }],
    ['a lint layer that hit repo.maxFiles or repo.maxFileBytes', { lintTruncated: true }],
  ])('is partial and page-narrowed for a repo scan with %s', (_name, flags) => {
    expect(cliScanScope({ kind: 'repo' }, flags)).toEqual({ scope: 'partial', narrowed: 'pages' });
  });

  it('is full when the repo scan had a runtime layer that finished', () => {
    expect(
      cliScanScope(
        { kind: 'repo' },
        {
          lintOnly: false,
          budgetExhausted: false,
          bootCrawlCapped: false,
          storiesCapped: false,
          storyFiltered: false,
          lintTruncated: false,
        },
      ),
    ).toEqual({ scope: 'full' });
  });

  it('is engine-narrowed when the config switches off a default engine', () => {
    for (const kind of ['repo', 'url'] as const) {
      expect(cliScanScope({ kind }, { enginesOff: true })).toEqual({
        scope: 'partial',
        narrowed: 'engines',
      });
    }
    expect(cliScanScope({ kind: 'repo' }, { enginesOff: true, lintOnly: true })).toEqual({
      scope: 'partial',
      narrowed: 'engines',
    });
    expect(cliScanScope({ kind: 'repo' }, { enginesOff: false })).toEqual({ scope: 'full' });
  });

  it('is full when the story limit was not hit', () => {
    expect(cliScanScope({ kind: 'repo' }, { storiesCapped: false })).toEqual({ scope: 'full' });
  });

  it('ignores unset narrowing flags', () => {
    expect(cliScanScope({ kind: 'repo' }, { changed: undefined, since: false })).toEqual({
      scope: 'full',
    });
  });

  it('treats an empty --engines list as not narrowing', () => {
    expect(cliScanScope({ kind: 'repo' }, { engines: [] })).toEqual({ scope: 'full' });
  });
});

describe('cliNarrowing', () => {
  it('prefers engines over pages', () => {
    expect(cliNarrowing({ engines: ['static'], previous: 'r.json' })).toBe('engines');
    expect(cliNarrowing({ previous: 'r.json' })).toBe('pages');
    expect(cliNarrowing({})).toBeUndefined();
    expect(cliNarrowing({ enginesOff: true, previous: 'r.json' })).toBe('engines');
  });
});
