import { describe, expect, it } from 'vitest';
import { scanNarrowing, scanScope } from './scope.js';

describe('scanScope', () => {
  it('is full and not narrowed for a plain repo scan', () => {
    expect(scanScope({ kind: 'repo' }, {})).toEqual({ scope: 'full' });
  });

  it('is partial for an app scan, which checks only the listed screens', () => {
    expect(scanScope({ kind: 'app' }, {})).toEqual({ scope: 'partial' });
  });

  it('is partial for a URL scan, with or without flags', () => {
    expect(scanScope({ kind: 'url' }, {})).toEqual({ scope: 'partial' });
    expect(scanScope({ kind: 'url' }, { routes: '/a' })).toEqual({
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
    expect(scanScope({ kind: 'repo' }, flags)).toEqual({ scope: 'partial', narrowed: 'pages' });
  });

  it('is partial and engine-narrowed with --engines, on any target', () => {
    for (const kind of ['repo', 'url'] as const) {
      expect(scanScope({ kind }, { engines: ['static'] })).toEqual({
        scope: 'partial',
        narrowed: 'engines',
      });
    }
  });

  it('is partial when the story limit was hit without --max-stories', () => {
    expect(scanScope({ kind: 'repo' }, { storiesCapped: true })).toEqual({
      scope: 'partial',
      narrowed: 'pages',
    });
  });

  it('is page-narrowed when a crawl hit its page limit', () => {
    expect(scanScope({ kind: 'url' }, { pagesCapped: true })).toEqual({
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
    expect(scanScope({ kind: 'repo' }, flags)).toEqual({ scope: 'partial', narrowed: 'pages' });
  });

  it('is full when the repo scan had a runtime layer that finished', () => {
    expect(
      scanScope(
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
      expect(scanScope({ kind }, { enginesOff: true })).toEqual({
        scope: 'partial',
        narrowed: 'engines',
      });
    }
    expect(scanScope({ kind: 'repo' }, { enginesOff: true, lintOnly: true })).toEqual({
      scope: 'partial',
      narrowed: 'engines',
    });
    expect(scanScope({ kind: 'repo' }, { enginesOff: false })).toEqual({ scope: 'full' });
  });

  it('is full when the story limit was not hit', () => {
    expect(scanScope({ kind: 'repo' }, { storiesCapped: false })).toEqual({ scope: 'full' });
  });

  it('ignores unset narrowing flags', () => {
    expect(scanScope({ kind: 'repo' }, { changed: undefined, since: false })).toEqual({
      scope: 'full',
    });
  });

  it('treats an empty --engines list as not narrowing', () => {
    expect(scanScope({ kind: 'repo' }, { engines: [] })).toEqual({ scope: 'full' });
  });
});

describe('scanNarrowing', () => {
  it('prefers engines over pages', () => {
    expect(scanNarrowing({ engines: ['static'], previous: 'r.json' })).toBe('engines');
    expect(scanNarrowing({ previous: 'r.json' })).toBe('pages');
    expect(scanNarrowing({})).toBeUndefined();
    expect(scanNarrowing({ enginesOff: true, previous: 'r.json' })).toBe('engines');
  });
});
