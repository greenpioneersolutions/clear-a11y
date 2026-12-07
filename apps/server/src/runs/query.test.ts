import { BadRequestException } from '@nestjs/common';
import { parseExportQuery, parseLifecycleQuery, parseRunsQuery } from './query.js';

describe('parseRunsQuery', () => {
  it('accepts an empty query', () => {
    expect(parseRunsQuery({})).toEqual({});
    expect(parseRunsQuery(undefined)).toEqual({});
  });

  it('normalizes date-only bounds to the start and end of the UTC day', () => {
    expect(parseRunsQuery({ since: '2026-12-01', until: '2026-12-01' })).toEqual({
      since: '2026-12-01T00:00:00.000Z',
      until: '2026-12-01T23:59:59.999Z',
    });
  });

  it('normalizes datetimes with an offset to UTC', () => {
    expect(parseRunsQuery({ since: '2026-12-01T02:00:00+02:00' }).since).toBe(
      '2026-12-01T00:00:00.000Z',
    );
  });

  it('accepts repo and source', () => {
    expect(parseRunsQuery({ repo: 'acme/web', source: 'retest' })).toEqual({
      repo: 'acme/web',
      source: 'retest',
    });
  });

  it.each([
    { repo: 'https://user:pw@github.com/a/b' },
    { since: 'yesterday' },
    { until: '2026-13-45' },
    { source: 'nope' },
    { since: '2026-12-05', until: '2026-12-01' },
    { repo: ['a/b', 'c/d'] },
  ])('rejects %j with a 400 and issues', (raw) => {
    try {
      parseRunsQuery(raw);
      expect.unreachable('should throw');
    } catch (err) {
      expect(err).toBeInstanceOf(BadRequestException);
      const body = (err as BadRequestException).getResponse() as { issues: unknown[] };
      expect(body.issues.length).toBeGreaterThan(0);
    }
  });
});

describe('parseLifecycleQuery', () => {
  it('defaults findings to none and validates the mode', () => {
    expect(parseLifecycleQuery({}).findings).toBe('none');
    expect(parseLifecycleQuery({ findings: 'open' }).findings).toBe('open');
    expect(() => parseLifecycleQuery({ findings: 'some' })).toThrow(BadRequestException);
  });
});

describe('parseExportQuery', () => {
  it('defaults format to json and kind to runs', () => {
    expect(parseExportQuery({})).toEqual({ format: 'json', kind: 'runs' });
  });

  it('accepts csv and findings and normalizes the run filters', () => {
    expect(
      parseExportQuery({ format: 'csv', kind: 'findings', repo: 'acme/web', until: '2026-12-01' }),
    ).toEqual({
      format: 'csv',
      kind: 'findings',
      repo: 'acme/web',
      until: '2026-12-01T23:59:59.999Z',
    });
  });

  it.each([{ format: 'xml' }, { kind: 'pages' }, { since: '2026-12-05', until: '2026-12-01' }])(
    'rejects %j with a 400',
    (raw) => {
      expect(() => parseExportQuery(raw)).toThrow(BadRequestException);
    },
  );
});
