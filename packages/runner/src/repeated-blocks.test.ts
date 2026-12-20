import { createFinding, type Finding } from '@clear-a11y/core';
import {
  blockNames,
  blockRepetition,
  blockShare,
  distinctNames,
  MIN_PAGES_TO_SETTLE,
  normalizeName,
  templatePages,
  repeatedBlockCheckEnabled,
  repeatedBlockPass,
  REPEATED_CONFIDENCE,
  type PageControlNames,
} from './repeated-blocks.js';

const SITE = 'https://shop.test';
const MENU = ['Shoes', 'Clothing', 'Accessories', 'Sale', 'Stores', 'Blog', 'Help'];

const stop = (name: string, index: number) => ({
  index,
  selector: `#nav a:nth-child(${index + 1})`,
  name,
  rect: { x: 0, y: 0, width: 10, height: 10 },
});

const missing = (path: string, names: readonly string[] = MENU, state = 'default'): Finding =>
  createFinding({
    ruleId: 'keyboard/skip-link-missing',
    wcag: ['2.4.1'],
    tier: 'needs-review',
    confidence: 0.5,
    engine: 'engine-keyboard',
    page: { url: `${SITE}${path}`, state, viewport: 'desktop' },
    target: { selector: '#site-header' },
    message: 'Keyboard users must press Tab 7 times to get past this navigation.',
    question: 'Can keyboard users skip this repeated navigation block some other way?',
    evidence: {
      // The block's stops, then the first stop after it.
      focusPath: [...names, 'Trail running shoe'].map(stop),
      data: { leadingNavStops: names.length },
    },
  });

const page = (path: string, names: readonly string[]): PageControlNames => ({
  url: `${SITE}${path}`,
  names: distinctNames(names),
});

const other = (path: string): Finding =>
  createFinding({
    ruleId: 'static/image-alt',
    wcag: ['1.1.1'],
    tier: 'violation',
    confidence: 0.95,
    engine: 'engine-static',
    page: { url: `${SITE}${path}` },
    target: { selector: 'img' },
    message: 'Image has no alt.',
  });

describe('normalizeName and distinctNames', () => {
  it('compares names without case, width variants or extra spaces', () => {
    expect(normalizeName('  Gift\n  CARDS ')).toBe('gift cards');
    expect(normalizeName('Ｓａｌｅ')).toBe('sale');
  });

  it('drops empty names and repeats, keeping the first order', () => {
    expect(distinctNames(['Home', '', ' home ', 'Blog', '   '])).toEqual(['home', 'blog']);
  });

  it('cuts very long names, and handles a long adversarial name quickly', () => {
    const long = `${' \t'.repeat(50_000)}x${' '.repeat(50_000)}`;
    const started = Date.now();
    expect(normalizeName(long)).toBe('x');
    expect(Date.now() - started).toBeLessThan(1000);
    expect(normalizeName('a'.repeat(500))).toHaveLength(120);
  });
});

describe('blockNames', () => {
  it('takes the names of the block stops only, not the stop after it', () => {
    expect(blockNames(missing('/'))).toEqual(MENU.map((n) => n.toLowerCase()));
  });

  it('uses the whole focus path when the block length is not recorded', () => {
    const f = missing('/');
    const { leadingNavStops: _drop, ...data } = f.evidence.data ?? {};
    expect(blockNames({ evidence: { ...f.evidence, data } })).toHaveLength(MENU.length + 1);
  });
});

describe('blockShare', () => {
  it('is the share of the block a page has', () => {
    expect(blockShare(['a', 'b', 'c', 'd'], new Set(['a', 'b', 'c', 'x']))).toBe(0.75);
    expect(blockShare([], new Set(['a']))).toBe(0);
  });
});

describe('blockRepetition', () => {
  it('finds the block on other pages of the same site', () => {
    const rep = blockRepetition(missing('/'), [
      page('/', MENU),
      page('/stores', [...MENU, 'Find a store']),
      page('/blog?page=2', ['Shoes', 'Clothing', 'Accessories', 'Sale', 'Stores', 'Blog']),
    ]);
    expect(rep).toEqual({
      repeatedOn: [`${SITE}/stores`, `${SITE}/blog?page=2`],
      compared: [`${SITE}/stores`, `${SITE}/blog?page=2`],
      sitePages: [`${SITE}/stores`, `${SITE}/blog?page=2`],
    });
  });

  it('needs most of the block (80%) on the other page', () => {
    const rep = blockRepetition(missing('/'), [page('/help', ['Shoes', 'Clothing', 'Sale'])]);
    expect(rep?.repeatedOn).toEqual([]);
    expect(rep?.compared).toEqual([`${SITE}/help`]);
  });

  it('does not compare the page with itself, another address of itself or another site', () => {
    const rep = blockRepetition(missing('/'), [
      page('/', MENU),
      page('/index.html', MENU),
      page('/?ref=mail', MENU),
      { url: 'https://other.test/', names: distinctNames(MENU) },
    ]);
    expect(rep).toEqual({ repeatedOn: [], compared: [], sitePages: [] });
  });

  it('counts each other page once', () => {
    const rep = blockRepetition(missing('/'), [page('/sale', MENU), page('/sale#top', MENU)]);
    expect(rep?.repeatedOn).toEqual([`${SITE}/sale`]);
  });

  it('leaves a block with fewer than three distinct names alone', () => {
    const f = missing('/', ['Read more', 'Read more', 'Read more', 'Next', 'Next']);
    expect(blockRepetition(f, [page('/a', ['Read more', 'Next'])])).toBeUndefined();
  });
});

describe('templatePages', () => {
  it('keeps the pages that share three or more names with another page', () => {
    expect(
      templatePages([
        page('/a', ['Home', 'Shop', 'Help', 'One']),
        page('/b', ['Home', 'Shop', 'Help', 'Two']),
        page('/c', ['Home', 'Continue']),
      ]),
    ).toEqual([`${SITE}/a`, `${SITE}/b`]);
  });

  it('keeps none when the pages share nothing (unrelated demos on one server)', () => {
    expect(templatePages([page('/a', ['Continue']), page('/b', ['Share', 'Close'])])).toEqual([]);
  });
});

describe('repeatedBlockPass', () => {
  it('raises a block repeated on another page to likely and drops the question', () => {
    const { findings, resolved } = repeatedBlockPass(
      [missing('/'), other('/')],
      [page('/', MENU), page('/stores', MENU)],
    );
    expect(resolved).toEqual([]);
    const [raised, untouched] = findings;
    expect(raised).toMatchObject({
      ruleId: 'keyboard/skip-link-missing',
      tier: 'likely',
      confidence: REPEATED_CONFIDENCE,
      engine: 'engine-keyboard',
    });
    expect(raised?.question).toBeUndefined();
    expect(raised?.message).toContain('on 1 other scanned page (/stores)');
    expect(raised?.evidence.data).toMatchObject({
      leadingNavStops: MENU.length,
      repeatedOn: [`${SITE}/stores`],
      pagesCompared: 1,
    });
    // The finding id (rule, target, state) doesn't change with the tier.
    expect(raised?.id).toBe(missing('/').id);
    expect(untouched).toEqual(other('/'));
  });

  it('raises every page that shares the block', () => {
    const { findings } = repeatedBlockPass(
      [missing('/'), missing('/stores'), missing('/blog')],
      [page('/', MENU), page('/stores', MENU), page('/blog', MENU)],
    );
    expect(findings.map((f) => f.tier)).toEqual(['likely', 'likely', 'likely']);
    expect(findings[0]?.message).toContain('on 2 other scanned pages (/stores, /blog)');
  });

  it(`settles a block on none of ${MIN_PAGES_TO_SETTLE} or more other pages of the site`, () => {
    const offers = ['Spring sale', 'Free delivery', 'Gift cards', 'Student discount', 'Outlet'];
    const landing = missing('/spring', offers);
    const { findings, resolved } = repeatedBlockPass(
      [landing],
      [page('/spring', offers), page('/', MENU), page('/stores', MENU)],
    );
    expect(findings).toEqual([]);
    expect(resolved).toEqual([
      {
        finding: landing,
        resolvedBy: {
          ruleId: 'keyboard/skip-link-missing',
          wcag: ['2.4.1'],
          engine: 'runner',
          page: landing.page,
          selector: '#site-header',
          evidence: {
            data: {
              mechanism: 'not-repeated',
              pagesCompared: 2,
              compared: [`${SITE}/`, `${SITE}/stores`],
            },
          },
        },
      },
    ]);
  });

  it('keeps the question when the other pages share no template: they are not one site', () => {
    const f = missing('/');
    const views = [
      page('/', MENU),
      page('/form', ['Continue']),
      page('/article', ['Share', 'Close']),
    ];
    expect(repeatedBlockPass([f], views)).toEqual({ findings: [f], resolved: [] });
  });

  it('keeps the question when only one other page was scanned', () => {
    const f = missing('/spring', ['Spring sale', 'Free delivery', 'Gift cards', 'Outlet']);
    const { findings, resolved } = repeatedBlockPass([f], [page('/spring', []), page('/', MENU)]);
    expect(findings).toEqual([f]);
    expect(resolved).toEqual([]);
  });

  it('keeps the question on a single-page scan', () => {
    const f = missing('/');
    expect(repeatedBlockPass([f], [page('/', MENU)])).toEqual({ findings: [f], resolved: [] });
  });

  it('keeps the question when the other pages are on another site', () => {
    const f = missing('/');
    const views = [
      page('/', MENU),
      { url: 'https://a.test/', names: ['x'] },
      { url: 'https://b.test/', names: ['y'] },
    ];
    expect(repeatedBlockPass([f], views).findings).toEqual([f]);
  });

  it('applies in every state and viewport of the page', () => {
    const { findings } = repeatedBlockPass(
      [missing('/', MENU, 'menu-open')],
      [page('/', MENU), page('/stores', MENU)],
    );
    expect(findings[0]).toMatchObject({ tier: 'likely', page: { state: 'menu-open' } });
  });

  it('leaves findings that are not skip-link-missing questions alone', () => {
    const late = { ...missing('/'), ruleId: 'keyboard/skip-link-late' };
    const already = { ...missing('/'), tier: 'likely' as const };
    const views = [page('/', MENU), page('/stores', MENU)];
    expect(repeatedBlockPass([late, already], views).findings).toEqual([late, already]);
  });
});

describe('repeatedBlockCheckEnabled', () => {
  it('runs when engine-keyboard runs', () => {
    expect(repeatedBlockCheckEnabled([{ name: 'engine-keyboard' }])).toBe(true);
    expect(repeatedBlockCheckEnabled([{ name: 'engine-static' }])).toBe(false);
  });
});
