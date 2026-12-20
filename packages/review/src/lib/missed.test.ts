import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ExpectedPageSchema } from '@clear-a11y/core';
import { createManualFinding } from './manual.js';
import {
  buildFixtureDraft,
  buildMissedExport,
  draftPagePath,
  redactNote,
  writeMissedExport,
} from './missed.js';
import { addManualFinding, createSession } from './session.js';
import {
  looksLikeEmail,
  placeholderText,
  readSnapshot,
  renderSnapshot,
  sanitizeSnapshot,
  TARGET_ID,
  type ElementSnapshot,
  type SnapshotElement,
} from './snapshot.js';
import { finding, scanResult } from '../../test/data.js';

const NOW = new Date('2026-12-04T10:00:00.000Z');
const URL = 'http://127.0.0.1:4173/a.html';

/** A header from a "real" site, full of things that must not leave the tester's machine. */
function realSnapshot(): ElementSnapshot {
  return {
    version: 1,
    lang: 'en-GB',
    root: {
      tag: 'header',
      attrs: [
        ['id', 'acme-header'],
        ['class', 'acme-brand-header'],
        ['data-track', 'jane.doe@acme-corp.com'],
      ],
      style: {
        color: 'rgb(119, 119, 119)',
        'background-color': 'rgb(255, 255, 255)',
        'font-family': '"Acme Sans", Helvetica, sans-serif',
        'background-image': 'url("https://cdn.acme-corp.com/bg.png")',
      },
      children: [
        { text: '\n  ' },
        {
          tag: 'a',
          attrs: [
            ['href', 'https://www.acme-corp.com/home?user=jane'],
            ['onclick', 'track("acme")'],
            ['style', 'color: red'],
          ],
          target: true,
          style: { color: 'rgb(170, 170, 170)' },
          children: [{ text: 'Acme Corp home' }],
        },
        {
          tag: 'img',
          attrs: [
            ['src', 'https://cdn.acme-corp.com/logo.png'],
            ['alt', ''],
            ['srcset', 'https://cdn.acme-corp.com/logo@2x.png 2x'],
          ],
          children: [],
        },
        {
          tag: 'h2',
          attrs: [['id', 'acme-contact']],
          children: [{ text: 'Call 020 7946 0958 or email jane.doe@acme-corp.com' }],
        },
        {
          tag: 'nav',
          attrs: [
            ['aria-labelledby', 'acme-contact'],
            ['aria-describedby', 'somewhere-else'],
          ],
          children: [
            {
              tag: 'a',
              attrs: [
                ['href', '#acme-contact'],
                ['aria-label', 'Contact Acme'],
              ],
              children: [{ text: 'Contact' }],
            },
          ],
        },
        {
          tag: 'input',
          attrs: [
            ['name', 'acme_account_number'],
            ['value', '4111111111111111'],
            ['type', 'text'],
            ['form', 'acme-form'],
          ],
          children: [],
        },
        { tag: 'acme-chat-widget', attrs: [['token', 'secret-123']], children: [] },
        { tag: 'script', attrs: [], children: [{ text: 'window.secret = "abc"' }] },
        {
          tag: 'svg',
          attrs: [['viewBox', '0 0 24 24']],
          children: [
            { tag: 'title', attrs: [], children: [{ text: 'Acme logo' }] },
            { tag: 'path', attrs: [['d', 'M12 2 L22 22 Z']], children: [] },
          ],
        },
      ],
    },
  };
}

const allStrings = (snap: ElementSnapshot) => JSON.stringify(snap);

describe('sanitizing a page copy', () => {
  it('removes text, URLs, emails, ids, scripts and anything else from the page', () => {
    const { snapshot, report } = sanitizeSnapshot(realSnapshot());
    const json = allStrings(snapshot);
    for (const secret of [
      'acme',
      'Acme',
      'jane',
      'https',
      'cdn.',
      '@',
      '020 7946',
      '4111',
      'secret',
      'track(',
      'Helvetica',
      'Corp',
      'Contact',
    ]) {
      expect(json, secret).not.toContain(secret);
    }
    expect(report).toMatchObject({
      removedScripts: 1,
      removedEventHandlers: 1,
      removedClasses: 1,
      removedInlineStyles: 1,
      removedDataAttributes: 1,
      renamedCustomElements: 1,
      danglingReferences: 2, // aria-describedby="somewhere-else" and form="acme-form"
    });
    expect(report.removedUrls).toBeGreaterThanOrEqual(3);
  });

  it('keeps structure, roles, empty alt, sizes of text and the styles that matter', () => {
    const { snapshot } = sanitizeSnapshot(realSnapshot());
    const root = snapshot.root;
    expect(snapshot.lang).toBe('en-GB');
    expect(root.tag).toBe('header');
    expect(root.attrs).toEqual([['id', 'id-1']]);
    expect(root.style).toEqual({
      color: 'rgb(119, 119, 119)',
      'background-color': 'rgb(255, 255, 255)',
      'font-family': 'sans-serif',
      'background-image': 'none',
    });
    const [link, img, h2, nav, input, custom, svg] = root.children.filter(
      (c): c is SnapshotElement => 'tag' in c,
    );
    // The marked element gets the draft's id and keeps a focusable href.
    expect(link).toMatchObject({
      tag: 'a',
      target: true,
      attrs: [
        ['id', TARGET_ID],
        ['href', '#'],
      ],
      style: { color: 'rgb(170, 170, 170)' },
    });
    expect((link?.children[0] as { text: string }).text).toHaveLength('Acme Corp home'.length);
    expect(img?.attrs.find(([k]) => k === 'alt')).toEqual(['alt', '']);
    expect(img?.attrs.find(([k]) => k === 'src')?.[1]).toMatch(/^data:image\/svg\+xml,/);
    // References still point at the same (renamed) element.
    expect(h2?.attrs).toEqual([['id', 'id-2']]);
    expect(nav?.attrs.find(([k]) => k === 'aria-labelledby')).toEqual(['aria-labelledby', 'id-2']);
    expect(nav?.children[0]).toMatchObject({
      attrs: [
        ['href', '#id-2'],
        ['aria-label', expect.stringMatching(/^[A-Z][a-z]+ [A-Z][a-z]+$/)],
      ],
    });
    expect(input?.attrs).toEqual([
      ['name', 'field-1'],
      ['value', '0000000000000000'],
      ['type', 'text'],
      ['form', expect.stringMatching(/^id-\d+$/)],
    ]);
    expect(custom).toMatchObject({ tag: 'custom-element-1', attrs: [] });
    expect(svg?.attrs).toEqual([['viewBox', '0 0 24 24']]);
    expect(svg?.children[0]).toMatchObject({ tag: 'title' });
    expect(svg?.children[1]).toMatchObject({ tag: 'path', attrs: [['d', 'M0 0h24v24H0z']] });
  });

  it('is idempotent, so a saved copy can be sanitized again on export', () => {
    const once = sanitizeSnapshot(realSnapshot()).snapshot;
    expect(sanitizeSnapshot(once).snapshot).toEqual(once);
  });

  it('adds the draft id to a marked element without one, and caps the size', () => {
    const big: ElementSnapshot = {
      version: 1,
      root: {
        tag: 'ul',
        attrs: [],
        children: Array.from({ length: 500 }, (_, i) => ({
          tag: 'li',
          attrs: [],
          ...(i === 0 ? { target: true } : {}),
          children: [{ text: `Item ${i}` }],
        })),
      },
    };
    const { snapshot, report } = sanitizeSnapshot(big);
    expect(snapshot.root.children).toHaveLength(299);
    expect(snapshot.root.children[0]).toMatchObject({ attrs: [['id', TARGET_ID]] });
    expect(report.truncated).toBe(true);
    expect(snapshot.truncated).toBe(true);
  });

  it('replaces text with placeholder words of the same lengths', () => {
    expect(placeholderText('Hello  world 2026')).toBe('Lorem ipsum 0000');
    expect(placeholderText('Sign in')).toHaveLength(7);
    expect(placeholderText(placeholderText('Ünïcode wörds here'))).toBe(
      placeholderText('Ünïcode wörds here'),
    );
  });

  it('rejects data that is not a snapshot', () => {
    expect(readSnapshot(undefined)).toBeUndefined();
    expect(readSnapshot({ version: 2, root: {} })).toBeUndefined();
    expect(readSnapshot('<div>')).toBeUndefined();
  });
});

describe('rendering a page copy', () => {
  it('escapes everything and writes void elements without a closing tag', () => {
    const html = renderSnapshot({
      tag: 'div',
      attrs: [['title', '"><script>']],
      style: { color: 'red' },
      children: [
        { text: '<b>&' },
        { tag: 'br', attrs: [], children: [] },
        { tag: 'span', attrs: [], children: [{ text: 'x' }] },
      ],
    });
    expect(html).toBe(
      '<div title="&quot;&gt;&lt;script&gt;" style="color: red">\n  &lt;b&gt;&amp;\n  <br>\n  <span>x</span>\n</div>',
    );
  });
});

describe('notes from the tester', () => {
  it('lose URLs, emails and long numbers but keep criteria numbers', () => {
    expect(
      redactNote(
        'See https://shop.example.com/cart and email a@b.co or call +44 20 7946 0958. Fails 1.4.3 and 2.4.7.',
      ),
    ).toBe('See [url] and email [email] or call [number]. Fails 1.4.3 and 2.4.7.');
    expect(redactNote('www.example.org   is   broken')).toBe('[url] is broken');
  });

  it('redacts the other shapes and leaves short numbers and plain words alone', () => {
    expect(redactNote('Write to JANE.DOE@Example.ORG today')).toBe('Write to [email] today');
    expect(redactNote('(see https://x.example/a) and git+ssh://host/repo')).toBe(
      '(see [url]) and [url]',
    );
    expect(redactNote('Docs at WWW.Example.org/help, not swww.x')).toBe('Docs at [url] not swww.x');
    expect(redactNote('Ext 555-1234, ticket 12.3, @mention, a@b, a@.co, x@y.c')).toBe(
      'Ext 555-1234, ticket 12.3, @mention, a@b, a@.co, x@y.c',
    );
    expect(redactNote('Card 4111 1111 1111 1111 fails')).toBe('Card [number] fails');
  });

  it('runs in linear time on long adversarial notes', () => {
    const n = 100_000;
    for (const note of [
      '!'.repeat(n),
      `a@${'!'.repeat(n)}`,
      '@'.repeat(n),
      'a@'.repeat(n),
      `a@${'a.'.repeat(n)}`,
      'a.'.repeat(n),
      'a'.repeat(n),
      `${'a+'.repeat(n)}:/`,
      'www'.repeat(n),
      ':/'.repeat(n),
      '1 '.repeat(n),
      `1${' '.repeat(n)}`,
      '+1'.repeat(n),
    ]) {
      const t = performance.now();
      redactNote(note);
      expect(performance.now() - t, note.slice(0, 12)).toBeLessThan(500);
    }
  });
});

describe('looking for emails in attribute and style values', () => {
  it('matches name@host.tld and nothing shorter', () => {
    expect(looksLikeEmail('jane.doe@acme-corp.com')).toBe(true);
    expect(looksLikeEmail('x a@b.c y')).toBe(true);
    expect(looksLikeEmail('a@@b.c')).toBe(false);
    expect(looksLikeEmail('@b.c')).toBe(false);
    expect(looksLikeEmail('a@.bc')).toBe(false);
    expect(looksLikeEmail('a@bc.')).toBe(false);
    expect(looksLikeEmail('a@b c.d')).toBe(false);
    expect(looksLikeEmail('a@b@c.d')).toBe(true);
  });

  it('runs in linear time on long adversarial values', () => {
    const n = 100_000;
    for (const value of ['a@'.repeat(n), `a@${'a'.repeat(n)}`, '!'.repeat(n), 'a@a.'.repeat(n)]) {
      const t = performance.now();
      looksLikeEmail(value);
      expect(performance.now() - t).toBeLessThan(500);
    }
  });

  it('sanitizes long hostile styles and attributes quickly', () => {
    const long = 'a'.repeat(1_999);
    const t = performance.now();
    sanitizeSnapshot({
      version: 1,
      root: {
        tag: 'div',
        attrs: Array.from({ length: 200 }, (_, i) => [`aria-x${i}`, `a@${long}`]),
        style: Object.fromEntries(
          Array.from({ length: 50 }, (_, i) => [`margin-${'a'.repeat(i + 1)}`, `a@${long}`]),
        ),
        children: [],
      },
    });
    expect(performance.now() - t).toBeLessThan(500);
  });
});

describe('closing gaps in the sanitizer', () => {
  it('keeps url(#id) paint references pointing at the renamed element and drops other url()s', () => {
    const { snapshot, report } = sanitizeSnapshot({
      version: 1,
      root: {
        tag: 'svg',
        attrs: [],
        target: true,
        children: [
          { tag: 'linearGradient', attrs: [['id', 'acme-gradient']], children: [] },
          {
            tag: 'rect',
            attrs: [
              ['fill', 'url(#acme-gradient)'],
              ['stroke', 'url(acme-logo.svg)'],
            ],
            children: [],
          },
          { tag: 'circle', attrs: [['fill', 'url(#elsewhere)']], children: [] },
        ],
      },
    });
    const json = JSON.stringify(snapshot);
    expect(json).not.toContain('acme');
    expect(json).not.toContain('elsewhere');
    const [, rect, circle] = snapshot.root.children as SnapshotElement[];
    expect(rect?.attrs).toEqual([['fill', 'url(#id-1)']]);
    expect(circle?.attrs).toEqual([]);
    expect(report.removedUrls).toBe(2);
    expect(sanitizeSnapshot(snapshot).snapshot).toEqual(snapshot);
  });

  it('replaces braille labels and drops raw-text elements', () => {
    const { snapshot } = sanitizeSnapshot({
      version: 1,
      root: {
        tag: 'div',
        attrs: [
          ['aria-braillelabel', 'Acme home'],
          ['aria-brailleroledescription', 'Acme button'],
        ],
        target: true,
        children: [
          { tag: 'plaintext', attrs: [], children: [{ text: '</div><script>x()</script>' }] },
          { tag: 'xmp', attrs: [], children: [{ text: 'Acme' }] },
        ],
      },
    });
    expect(JSON.stringify(snapshot)).not.toContain('Acme');
    expect(snapshot.root.children).toEqual([]);
  });

  it('builds page paths only from the digits of the criterion', () => {
    const f = { ...finding(), wcag: ['../../../etc/x.1'] };
    expect(draftPagePath(f)).toMatch(/^wcag\/[0-9-]+-missed-[a-z0-9]+$/);
    expect(draftPagePath({ ...f, wcag: ['-->'] })).toMatch(/^wcag\/x-missed-/);
  });
});

function sessionWithIssue(snapshot?: unknown) {
  const auto = finding({ selector: '#home', ruleId: 'static/color-contrast', wcag: ['1.4.3'] });
  let session = createSession({
    result: scanResult([auto]),
    reportPath: 'report.json',
    tester: 'Sam',
    now: NOW,
    id: 's1',
  });
  const manual = createManualFinding({
    page: { url: URL, state: 'default', viewport: 'desktop' },
    selector: '#home',
    sc: '2.4.4',
    note: 'The logo link on https://shop.example.com has no text that says it goes to the home page.',
    tester: 'Sam',
    now: NOW,
    ...(snapshot ? { snapshot } : {}),
  });
  session = addManualFinding(session, manual, NOW);
  return { session, manual };
}

describe('logged issues keep a sanitized copy', () => {
  it('stores the snapshot only after sanitizing it, and ignores data that is not one', () => {
    const { manual } = sessionWithIssue(realSnapshot());
    const stored = manual.evidence.data?.['snapshot'] as ElementSnapshot;
    expect(stored).toEqual(sanitizeSnapshot(realSnapshot()).snapshot);
    expect(JSON.stringify(stored)).not.toContain('acme');
    const bad = sessionWithIssue({ nope: true }).manual;
    expect(bad.evidence.data?.['snapshot']).toBeUndefined();
  });
});

describe('fixture drafts', () => {
  it('builds a fixture page, an expected entry and a missed-issue report', () => {
    const { session, manual } = sessionWithIssue(realSnapshot());
    const draft = buildFixtureDraft(manual, session);
    const page = draftPagePath(manual);
    expect(page).toMatch(/^wcag\/2-4-4-missed-[a-z0-9]{8}$/);
    expect(draft.fromSnapshot).toBe(true);

    expect(draft.html).toMatch(/^<!doctype html>\n<html lang="en-GB">/);
    expect(draft.html).toContain('<title>Missed issue: 2.4.4 Link Purpose (In Context)</title>');
    expect(draft.html).toContain(
      `<a id="${TARGET_ID}" href="#" style="color: rgb(170, 170, 170)">`,
    );
    expect(draft.html).toContain(`Expected findings live in fixtures/expected/${page}.json`);
    expect(draft.html).not.toMatch(/acme|https|<script/i);
    expect(draft.html).toContain('[url]'); // the tester's note, redacted, in the comment

    expect(ExpectedPageSchema.parse(draft.expected)).toEqual({
      page: `${page}.html`,
      title: 'Missed issue: 2.4.4 Link Purpose (In Context)',
      correctPattern: false,
      issues: [
        {
          id: `${page}#1`,
          wcag: ['2.4.4'],
          selector: '#missed-issue',
          layer: 'TODO',
          description: 'The logo link on [url] has no text that says it goes to the home page.',
        },
      ],
    });

    expect(draft.issue.title).toBe('missed: 2.4.4 Link Purpose (In Context)');
    for (const heading of [
      '### WCAG success criterion',
      '### Minimal HTML reproduction',
      '### Who is affected, and how?',
      '### How did a human auditor find it?',
      '### What did Clear A11Y report?',
      '### Clear A11Y version',
    ]) {
      expect(draft.issue.body).toContain(heading);
    }
    expect(draft.issue.body).toContain('```html\n<!doctype html>');
    expect(draft.issue.body).toContain('`static/color-contrast` (violation)');
    expect(draft.issue.body).not.toContain(URL);
    expect(draft.notes.join(' ')).toMatch(/Removed 1 script\(s\), 1 inline event handler\(s\)/);
  });

  it('writes a stub with a TODO selector when the issue has no page copy', () => {
    const { session, manual } = sessionWithIssue();
    const draft = buildFixtureDraft(manual, session);
    expect(draft.fromSnapshot).toBe(false);
    expect(draft.expected.issues[0]?.selector).toBe('TODO');
    expect(draft.html).toContain('<p>TODO: build the barrier here.</p>');
    expect(draft.notes.join(' ')).toContain('no page copy');
  });

  it('exports every logged issue as local files, with a README that says to check them', async () => {
    const { session, manual } = sessionWithIssue(realSnapshot());
    const exp = buildMissedExport(session);
    const page = draftPagePath(manual);
    const name = page.split('/')[1] as string;
    expect(exp.files.map((f) => f.path)).toEqual([
      `fixtures/site/${page}.html`,
      `fixtures/expected/${page}.json`,
      `issues/${name}.md`,
      'README.md',
    ]);
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-missed-'));
    const written = await writeMissedExport(dir, exp);
    expect(written).toHaveLength(4);
    const readme = await readFile(join(dir, 'README.md'), 'utf-8');
    expect(readme).toContain('**Check every file before you share it.**');
    expect(readme).toContain('Nothing here was filed or sent anywhere.');
    const expected = JSON.parse(
      await readFile(join(dir, 'fixtures', 'expected', `${page}.json`), 'utf-8'),
    );
    expect(expected.issues[0].selector).toBe('#missed-issue');

    const empty = createSession({
      result: scanResult([finding()]),
      reportPath: 'r.json',
      tester: 'Sam',
      now: NOW,
    });
    expect(buildMissedExport(empty)).toEqual({ drafts: [], files: [] });
  });
});
