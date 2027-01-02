import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { countBy, parseTop25, splitCriterion, TOP25_HEADING } from './top25.ts';

const post = readFileSync(
  join(import.meta.dirname, '..', '..', 'content', 'blog', 'top-25-wcag-failures.md'),
  'utf-8',
);

const table = (rows: string[]) =>
  [
    'Intro.',
    '',
    TOP25_HEADING,
    '',
    'Some text.',
    '',
    '| Rank | Criterion | Usually found by | Typical tools | Clear A11Y today | Status | Ticket |',
    '| ---- | --------- | ---------------- | ------------- | ---------------- | ------ | ------ |',
    ...rows,
    '',
    '## Next section',
  ].join('\n');

const row = (rank: number, crit = '**1.4.3** Contrast (minimum)', by = 'Tools', status = 'Ahead') =>
  `| ${rank} | ${crit} | ${by} | x | y | ${status} | [#1](https://example.com) |`;

describe('splitCriterion', () => {
  it('splits the number from the name and drops rank notes', () => {
    expect(splitCriterion('**1.1.1** Non-text content (up from 4)')).toEqual({
      criterion: '1.1.1',
      name: 'Non-text content',
    });
    expect(splitCriterion('**1.3.1** Info and relationships (down from 3)')).toEqual({
      criterion: '1.3.1',
      name: 'Info and relationships',
    });
  });

  it('keeps brackets that are part of the name', () => {
    expect(splitCriterion('**1.4.3** Contrast (minimum)')).toEqual({
      criterion: '1.4.3',
      name: 'Contrast (minimum)',
    });
  });

  it('throws without a bold number', () => {
    expect(() => splitCriterion('1.4.3 Contrast')).toThrow(/bold/);
  });
});

describe('parseTop25', () => {
  it('reads every row in rank order', () => {
    const rows = Array.from({ length: 25 }, (_, i) => row(i + 1));
    rows[20] = row(21, '**2.5.8** Target size (minimum)', 'People and tools', 'On par');
    const items = parseTop25(table(rows));
    expect(items).toHaveLength(25);
    expect(items[20]).toEqual({
      rank: 21,
      criterion: '2.5.8',
      name: 'Target size (minimum)',
      foundBy: 'people and tools',
      status: 'on par',
    });
  });

  it('fails on a missing heading, a short table or ranks out of order', () => {
    expect(() => parseTop25('no table here')).toThrow(/heading/);
    expect(() => parseTop25(table([row(1), row(2)]))).toThrow(/expected/);
    const swapped = Array.from({ length: 25 }, (_, i) => row(i + 1));
    swapped[0] = row(2);
    expect(() => parseTop25(table(swapped))).toThrow(/rank/);
  });

  it('fails on an unknown status or finder', () => {
    const rows = Array.from({ length: 25 }, (_, i) => row(i + 1));
    rows[3] = row(4, undefined, 'Robots');
    expect(() => parseTop25(table(rows))).toThrow(/Usually found by/);
  });

  it('stays linear on a long adversarial line', () => {
    const long = `| 1 | **${'1.'.repeat(50_000)}** ${' ('.repeat(50_000)} | Tools | x | y | Ahead | z |`;
    expect(() => parseTop25(table([long]))).toThrow(/expected/);
  });

  it('reads the real post', () => {
    const items = parseTop25(post);
    expect(items[0]).toMatchObject({ rank: 1, criterion: '1.4.3' });
    const found = countBy(items, 'foundBy', ['people', 'people and tools', 'tools']);
    expect([...found.values()].reduce((a, b) => a + b, 0)).toBe(25);
  });
});
