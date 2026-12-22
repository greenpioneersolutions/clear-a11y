import { readFileSync } from 'node:fs';
import { openFixture, seededExpectedFiles } from '@clear-a11y/test-utils';
import { createVoiceEngine } from '../src/index.js';

async function scanFixture(page: string) {
  const fixture = await openFixture(page);
  try {
    return await createVoiceEngine().run(fixture.ctx);
  } finally {
    await fixture.close();
  }
}

const summary = (findings: Awaited<ReturnType<typeof scanFixture>>) =>
  findings.map((f) => `${f.ruleId} ${f.target.selector} ${f.tier}`);

describe('engine-voice (integration)', () => {
  it('reports nothing on the blank fixture page', async () => {
    expect(await scanFixture('blank.html')).toEqual([]);
  });

  it.each([
    ['voice/no-match.html', 'voice/no-match #offers likely'],
    ['voice/ambiguous-name.html', 'voice/ambiguous-name #edit-1 needs-review'],
    // A link and a button share one name: asked on the button, with lower confidence.
    ['voice/ambiguous-name-roles.html', 'voice/ambiguous-name #checkout needs-review'],
    ['voice/non-actionable-match.html', 'voice/non-actionable-match #subscribe likely'],
    ['voice/no-visible-label.html', 'voice/no-visible-label #size-guide needs-review'],
    // A label drawn with CSS, and hidden words inside a label (#205).
    ['at/label-in-name-css.html', 'voice/no-match #subscribe likely'],
    ['at/label-in-name-hidden-words.html', 'voice/no-match #buy likely'],
    ['voice/hidden-from-numbers.html', 'voice/hidden-from-numbers #favourite likely'],
    // Harder real-world cases and labels that aren't wired up (#205).
    ['voice/no-match-url-name.html', 'voice/no-match #report-link likely'],
    ['voice/no-match-menu-shortcut.html', 'voice/no-match #item-rename likely'],
    ['voice/no-match-field-label.html', 'voice/no-match #recipe-q likely'],
    ['voice/no-match-unwired.html', 'voice/no-match #gift-message likely'],
    ['voice/no-match-placeholder.html', 'voice/no-match #recipe-search needs-review'],
    // A real mismatch in Thai, written without spaces, is still found.
    ['voice/no-match-thai.html', 'voice/no-match #home-th likely'],
  ])('finds the seeded barrier on %s', async (page, expected) => {
    expect(summary(await scanFixture(page))).toEqual([expected]);
  });

  it.each([
    'voice/no-match-ok.html',
    'voice/ambiguous-name-ok.html',
    'voice/non-actionable-match-ok.html',
    'voice/no-visible-label-ok.html',
    'voice/hidden-from-numbers-ok.html',
    'voice/ok.html',
    'at/label-in-name-ok.html',
    // Clipped text, icon-font words, a trailing hint and a one-letter symbol (#205).
    'at/label-in-name-rendered-ok.html',
    'at/link-text-generic-ok.html',
    // The browser's own fields and picker button of date and time inputs (#93).
    'at/native-date-time-inputs-ok.html',
    'static/ok.html',
    // Text beside fields, menu shortcuts, and Japanese, Chinese and Thai labels (#205).
    'voice/no-match-unwired-ok.html',
    'voice/no-match-menu-shortcut-ok.html',
    'voice/no-match-cjk-ok.html',
    // A link named by its address, or a field whose aria-label replaces its label, done right (#205).
    'voice/no-match-url-name-ok.html',
    'voice/no-match-field-label-ok.html',
    // Single letters on an A-Z index, and logo links whose pictures show their names (#205).
    'voice/no-visible-label-letters-ok.html',
    'voice/no-visible-label-pictures-ok.html',
    // Carousel and pager dots whose names differ only by a number (#205).
    'voice/no-visible-label-dots-ok.html',
  ])('stays silent on the correct pattern %s', async (page) => {
    expect(summary(await scanFixture(page))).toEqual([]);
  });

  it('does not call links and a button drawn as pictures of their words icon-only', async () => {
    // They are 1.4.5 questions (at/image-of-text); a voice user reads and says the pictured words.
    expect(summary(await scanFixture('at/image-of-text.html'))).toEqual([]);
  });

  it('gives the evidence a person needs: the command, the label and what it reached', async () => {
    const [f] = await scanFixture('voice/no-match.html');
    expect(f?.message).toContain('"click Email me offers"');
    expect(f?.evidence.data).toMatchObject({
      command: 'click Email me offers',
      visibleLabel: 'Email me offers',
      labelSource: 'adjacent',
      accessibleName: 'Marketing consent',
      reaches: [],
    });
    const [g] = await scanFixture('voice/ambiguous-name.html');
    expect(g?.evidence.data).toMatchObject({
      count: 3,
      controls: ['#edit-1', '#edit-2', '#edit-3'],
      matchedControls: [
        { selector: '#edit-1', role: 'button', name: 'Edit' },
        { selector: '#edit-2', role: 'button', name: 'Edit' },
        { selector: '#edit-3', role: 'button', name: 'Edit' },
      ],
      sameRoleRepeats: true,
    });
    expect(g?.confidence).toBe(0.5);
    expect(g?.question).toBeTruthy();
    const [r] = await scanFixture('voice/ambiguous-name-roles.html');
    expect(r?.confidence).toBe(0.3);
    expect(r?.evidence.data).toMatchObject({
      controls: ['#checkout-link', '#checkout'],
      matchedControls: [
        { selector: '#checkout-link', role: 'link', name: 'Checkout' },
        { selector: '#checkout', role: 'button', name: 'Checkout' },
      ],
      sameRoleRepeats: false,
    });
  });

  it('reads text beside a field that nothing connects to it as the label people say (#205)', async () => {
    const [f] = await scanFixture('voice/no-match-unwired.html');
    expect(f?.message).toContain('"click Gift message"');
    expect(f?.evidence.data).toMatchObject({
      visibleLabel: 'Gift message',
      labelSource: 'nearby',
      labelAmbiguous: false,
      accessibleName: 'Personal note',
    });
    const [m] = await scanFixture('voice/no-match-menu-shortcut.html');
    expect(m?.evidence.announcement).toBe('click Rename');
    const [p] = await scanFixture('voice/no-match-placeholder.html');
    expect(p?.question).toMatch(/\?$/);
  });

  it('reports nothing (any tier) on every correct-pattern page of the fixture site', async () => {
    const ok: string[] = [];
    for (const file of seededExpectedFiles()) {
      const json = JSON.parse(readFileSync(file, 'utf-8')) as {
        page: string;
        correctPattern: boolean;
      };
      if (json.correctPattern) ok.push(json.page);
    }
    expect(ok.length).toBeGreaterThan(20);
    // Four pages at a time: one after another took over the old 300 s limit once the fixture
    // site passed 450 correct-pattern pages (#413, #420, #423).
    const pages = ok.sort();
    const noisy: string[][] = pages.map(() => []);
    let next = 0;
    const worker = async () => {
      for (let i = next++; i < pages.length; i = next++) {
        const page = pages[i] as string;
        for (const f of await scanFixture(page))
          noisy[i]?.push(`${page}: ${f.ruleId} ${f.target.selector}`);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    expect(noisy.flat()).toEqual([]);
  }, 600_000);
});
