import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Finding } from '@clear-a11y/core';
import {
  expectFinding,
  expectNoFinding,
  fixtureHarness,
  fixturesExpectedDir,
  seededExpectedFiles,
} from '@clear-a11y/test-utils';
import { createWidgetsEngine } from '../src/index.js';

const harness = fixtureHarness();
afterAll(() => harness.close());

const scan = async (path: string, state?: string): Promise<Finding[]> => {
  const fx = await harness.open(path, state ? { state, stateMeta: { kind: state } } : {});
  try {
    return await createWidgetsEngine().run(fx.ctx);
  } finally {
    await fx.close();
  }
};

/** Every page of the fixture site with its expected file, so we can check all ok pages. */
function expectedPages(): Array<{ page: string; correctPattern: boolean }> {
  return seededExpectedFiles()
    .map((f) => JSON.parse(readFileSync(f, 'utf-8')) as { page: string; correctPattern: boolean })
    .map(({ page, correctPattern }) => ({ page, correctPattern }))
    .sort((a, b) => relative('', a.page).localeCompare(b.page));
}

describe('engine-widgets (integration)', () => {
  it('reports nothing on the blank fixture page', async () => {
    expect(await scan('blank.html')).toEqual([]);
  });

  describe('time budget (ADR 0026)', () => {
    const reports = async (config?: { budgetMs: number }): Promise<string[]> => {
      const fx = await harness.open(
        'widgets/disclosure-keyboard-ok.html',
        config ? { config: { widgets: config } } : {},
      );
      const seen: string[] = [];
      try {
        await createWidgetsEngine().run({ ...fx.ctx, reportIncomplete: (r) => seen.push(r) });
      } finally {
        await fx.close();
      }
      return seen;
    };

    it('reports the page once when the budget stops the widget scripts', async () => {
      // Two disclosures: the budget runs out after the first one at the latest.
      expect(await reports({ budgetMs: 1 })).toEqual(['time-budget']);
    });

    it('reports nothing when every widget script ran', async () => {
      expect(await reports()).toEqual([]);
    });
  });

  it('only runs in the default state', async () => {
    expect(await scan('widgets/tabs-no-arrow-keys.html', 'form-invalid')).toEqual([]);
  });

  describe('widgets/tabs-keyboard', () => {
    it('finds inactive tabs that keyboards cannot reach (S00c seed)', async () => {
      const f = expectFinding(await scan('widgets/tabs-no-arrow-keys.html'), {
        ruleId: 'widgets/tabs-keyboard',
        wcag: '2.1.1',
        selector: '#tab-2',
      });
      expect(f.tier).toBe('violation');
      expect(f.message).toContain('#tab-3');
      expect(f.evidence.focusPath?.[0]?.selector).toBe('#tab-1');
    });

    it('finds a tab list with no focusable tab', async () => {
      const f = expectFinding(await scan('widgets/tabs-keyboard.html'), {
        ruleId: 'widgets/tabs-keyboard',
        selector: '#plan-tabs',
      });
      expect(f.tier).toBe('violation');
    });

    it('accepts vertical tabs with Up/Down Arrow', async () => {
      expect(await scan('widgets/tabs-keyboard-ok.html')).toEqual([]);
    });
  });

  describe('widgets/tabs-selected-state', () => {
    it('finds aria-selected that does not follow the shown panel', async () => {
      const findings = await scan('widgets/tabs-selected-state.html');
      const f = expectFinding(findings, {
        ruleId: 'widgets/tabs-selected-state',
        selector: '#tab-shipping',
      });
      expect(f.tier).toBe('violation');
      expect(f.wcag).toEqual(['4.1.2']);
      expectNoFinding(findings, { ruleId: 'widgets/tabs-keyboard' });
    });

    it('accepts manual activation', async () => {
      expect(await scan('widgets/tabs-selected-state-ok.html')).toEqual([]);
    });
  });

  describe('widgets/menu-keyboard', () => {
    it('finds menu items the keyboard cannot reach', async () => {
      const f = expectFinding(await scan('widgets/menu-keyboard.html'), {
        ruleId: 'widgets/menu-keyboard',
        selector: '#actions-button',
      });
      expect(f.tier).toBe('violation');
      expect(f.wcag).toEqual(['2.1.1']);
      expect(f.message).toContain('#action-track');
    });

    it('accepts the APG actions menu button', async () => {
      expect(await scan('widgets/menu-keyboard-ok.html')).toEqual([]);
    });
  });

  describe('widgets/combobox-keyboard', () => {
    it('finds a combobox whose state is only visual', async () => {
      const f = expectFinding(await scan('widgets/combobox-keyboard.html'), {
        ruleId: 'widgets/combobox-keyboard',
        selector: '#country-combobox',
      });
      expect(f.tier).toBe('violation');
      expect(f.wcag).toEqual(['4.1.2']);
      expect(f.message).toMatch(/aria-expanded/);
      expect(f.message).toMatch(/only visually/);
    });

    it('accepts the APG list autocomplete combobox', async () => {
      expect(await scan('widgets/combobox-keyboard-ok.html')).toEqual([]);
    });
  });

  describe('widgets/listbox-keyboard', () => {
    it('finds a listbox whose active option is only visual', async () => {
      const f = expectFinding(await scan('widgets/listbox-keyboard.html'), {
        ruleId: 'widgets/listbox-keyboard',
        selector: '#size-list',
      });
      expect(f.tier).toBe('violation');
      expect(f.wcag).toEqual(['4.1.2']);
    });

    it('accepts the APG single-select listbox', async () => {
      expect(await scan('widgets/listbox-keyboard-ok.html')).toEqual([]);
    });
  });

  describe('widgets/dialog-initial-focus', () => {
    it('finds a dialog that does not take focus and a dialog without a name', async () => {
      const findings = await scan('widgets/dialog-initial-focus.html');
      const focus = expectFinding(findings, {
        ruleId: 'widgets/dialog-initial-focus',
        selector: '#filters-dialog',
      });
      expect(focus).toMatchObject({ tier: 'likely', wcag: ['2.4.3'] });
      const name = expectFinding(findings, {
        ruleId: 'widgets/dialog-initial-focus',
        selector: '#share-dialog',
      });
      expect(name).toMatchObject({ tier: 'violation', wcag: ['4.1.2'] });
    });

    it('finds the unlinked settings dialog by probing its opener', async () => {
      expectFinding(await scan('states/modal-focus.html'), {
        ruleId: 'widgets/dialog-initial-focus',
        wcag: '2.4.3',
        selector: '#settings-dialog',
      });
    });

    it('accepts the APG modal dialog (its controls all take focus)', async () => {
      expect(await scan('widgets/dialog-initial-focus-ok.html')).toEqual([]);
    });
  });

  describe('widgets/dialog-controls-keyboard', () => {
    it('finds lightbox and dialog controls Tab never reaches', async () => {
      const findings = await scan('widgets/dialog-controls-keyboard.html');
      for (const selector of ['#lb-prev', '#lb-next']) {
        expect(
          expectFinding(findings, { ruleId: 'widgets/dialog-controls-keyboard', selector }),
        ).toMatchObject({ tier: 'violation', wcag: ['2.1.1'] });
      }
      const close = expectFinding(findings, {
        ruleId: 'widgets/dialog-controls-keyboard',
        selector: '#share-close',
      });
      expect(close).toMatchObject({ tier: 'violation' });
      expect(close.message).toContain('Escape does not close');
      // The lightbox Close button takes focus: nothing to report on it.
      expectNoFinding(findings, {
        ruleId: 'widgets/dialog-controls-keyboard',
        selector: '#lb-close',
      });
    });

    it('accepts a lightbox whose trap cycles through every button, and a native dialog', async () => {
      expect(await scan('widgets/dialog-controls-keyboard-ok.html')).toEqual([]);
    });
  });

  describe('widgets/carousel-keyboard', () => {
    it('finds slides no key changes and a picker that marks the wrong slide', async () => {
      const findings = await scan('widgets/carousel-keyboard.html');
      expect(
        expectFinding(findings, { ruleId: 'widgets/carousel-keyboard', selector: '#trips' }),
      ).toMatchObject({ tier: 'violation', wcag: ['2.1.1'] });
      const picker = expectFinding(findings, {
        ruleId: 'widgets/carousel-keyboard',
        selector: '#review-dot-2',
      });
      expect(picker).toMatchObject({ tier: 'violation', wcag: ['4.1.2'] });
      expect(picker.message).toContain('#review-dot-1');
      // The review buttons are native: Enter changes the review, so no 2.1.1 there.
      expectNoFinding(findings, { ruleId: 'widgets/carousel-keyboard', selector: '#reviews' });
    });

    it('accepts the APG carousel with a picker that follows the slide', async () => {
      expect(await scan('widgets/carousel-keyboard-ok.html')).toEqual([]);
    });
  });

  describe('widgets/disclosure-keyboard', () => {
    it('finds a click-only toggle and a stale aria-expanded', async () => {
      const findings = await scan('widgets/disclosure-keyboard.html');
      expect(
        expectFinding(findings, {
          ruleId: 'widgets/disclosure-keyboard',
          selector: '#returns-toggle',
        }),
      ).toMatchObject({ tier: 'violation', wcag: ['2.1.1'] });
      expect(
        expectFinding(findings, {
          ruleId: 'widgets/disclosure-keyboard',
          selector: '#warranty-toggle',
        }),
      ).toMatchObject({ tier: 'violation', wcag: ['4.1.2'] });
    });

    it('accepts the APG FAQ disclosures', async () => {
      expect(await scan('widgets/disclosure-keyboard-ok.html')).toEqual([]);
    });
  });

  describe('widgets/nav-menu-keyboard', () => {
    it('finds submenu links no key reaches and focus dropped after Escape', async () => {
      const findings = await scan('widgets/nav-menu-keyboard.html');
      const shop = expectFinding(findings, {
        ruleId: 'widgets/nav-menu-keyboard',
        selector: '#shop-toggle',
      });
      expect(shop).toMatchObject({ tier: 'violation', wcag: ['2.1.1'] });
      expect(shop.message).toContain('none of its links');
      const learn = expectFinding(findings, {
        ruleId: 'widgets/nav-menu-keyboard',
        selector: '#learn-toggle',
      });
      expect(learn).toMatchObject({ tier: 'violation', wcag: ['2.1.1'] });
      expect(learn.message).toContain('closes again');
      expect(
        expectFinding(findings, { ruleId: 'widgets/nav-menu-keyboard', selector: '#about-toggle' }),
      ).toMatchObject({ tier: 'likely', wcag: ['2.4.3'] });
      // The link trigger opens with Enter only, as links do: no disclosure question about Space.
      expectNoFinding(findings, { ruleId: 'widgets/disclosure-keyboard' });
    });

    it('accepts the APG disclosure navigation menu', async () => {
      expect(await scan('widgets/nav-menu-keyboard-ok.html')).toEqual([]);
    });
  });

  describe('widgets/grid-keyboard', () => {
    it('finds grid cells the keyboard cannot reach', async () => {
      const f = expectFinding(await scan('widgets/grid-keyboard.html'), {
        ruleId: 'widgets/grid-keyboard',
        selector: '#june-grid',
      });
      expect(f.tier).toBe('violation');
    });

    it('accepts the APG grid with arrow keys', async () => {
      expect(await scan('widgets/grid-keyboard-ok.html')).toEqual([]);
    });
  });

  describe('widgets/slider-keyboard', () => {
    it('finds a slider no key moves', async () => {
      const f = expectFinding(await scan('widgets/slider-keyboard.html'), {
        ruleId: 'widgets/slider-keyboard',
        selector: '#volume',
      });
      expect(f).toMatchObject({ tier: 'violation', wcag: ['2.1.1'] });
    });

    it('accepts the APG slider', async () => {
      expect(await scan('widgets/slider-keyboard-ok.html')).toEqual([]);
    });
  });

  describe('widgets/radio-group-keyboard', () => {
    it('finds radios the arrow keys cannot reach', async () => {
      const f = expectFinding(await scan('widgets/radio-group-keyboard.html'), {
        ruleId: 'widgets/radio-group-keyboard',
        selector: '#delivery',
      });
      expect(f).toMatchObject({ tier: 'violation', wcag: ['2.1.1'] });
      expect(f.message).toContain('Only 1 of 3 radios');
    });

    it('accepts the APG radio group', async () => {
      expect(await scan('widgets/radio-group-keyboard-ok.html')).toEqual([]);
    });
  });

  describe('widgets/tree-keyboard', () => {
    it('finds a folder that opens with a click but no key', async () => {
      const f = expectFinding(await scan('widgets/tree-keyboard.html'), {
        ruleId: 'widgets/tree-keyboard',
        selector: '#folder-docs',
      });
      expect(f).toMatchObject({ tier: 'violation', wcag: ['2.1.1'] });
    });

    it('accepts the APG tree view', async () => {
      expect(await scan('widgets/tree-keyboard-ok.html')).toEqual([]);
    });
  });

  describe('widgets/custom-control-keyboard', () => {
    it('finds custom controls a click works but no key does, and asks about a missing key', async () => {
      const findings = await scan('widgets/custom-control-keyboard.html');
      const rule = 'widgets/custom-control-keyboard';
      expect(
        expectFinding(findings, { ruleId: rule, wcag: '2.1.1', selector: '#notify' }).tier,
      ).toBe('violation');
      expect(
        expectFinding(findings, { ruleId: rule, wcag: '2.1.1', selector: '#copy-link' }).tier,
      ).toBe('violation');
      const sw = expectFinding(findings, { ruleId: rule, wcag: '4.1.2', selector: '#newsletter' });
      expect(sw.tier).toBe('needs-review');
      expect(sw.question).toMatch(/Space/);
      // The GDS "Link with a role=button does not work with space bar" pattern.
      const link = expectFinding(findings, { ruleId: rule, wcag: '2.1.1', selector: '#continue' });
      expect(link.tier).toBe('needs-review');
    });

    it('finds the seeded retest/after.html miss', async () => {
      const findings = await scan('retest/after.html');
      expectFinding(findings, {
        ruleId: 'widgets/custom-control-keyboard',
        wcag: '2.1.1',
        selector: '#notify',
      });
      // The wishlist control handles Enter and Space.
      expect(
        findings.filter(
          (f) =>
            f.ruleId === 'widgets/custom-control-keyboard' &&
            f.target.selector.includes('wishlist'),
        ),
      ).toEqual([]);
    });

    it('accepts custom controls that handle Enter and Space', async () => {
      expect(await scan('widgets/custom-control-keyboard-ok.html')).toEqual([]);
    });

    it('finds the seeded copy of the GDS space-bar row: a link to another page with role=button', async () => {
      const findings = await scan('widgets/gds-link-button-space.html');
      expectFinding(findings, {
        ruleId: 'widgets/custom-control-keyboard',
        wcag: '2.1.1',
        selector: '#continue',
      });
      expect(await scan('widgets/gds-link-button-space-ok.html')).toEqual([]);
    });
  });

  describe('widgets/unmarked-widget-keyboard', () => {
    it('finds tabs, an accordion and a menu built without ARIA that only a click opens', async () => {
      const findings = await scan('widgets/unmarked-widget-keyboard.html');
      const rule = 'widgets/unmarked-widget-keyboard';
      expect(
        expectFinding(findings, { ruleId: rule, wcag: '2.1.1', selector: '#size-tabs' }).tier,
      ).toBe('likely');
      expect(
        expectFinding(findings, { ruleId: rule, wcag: '2.1.1', selector: '#account-toggle' }).tier,
      ).toBe('likely');
      const faq = expectFinding(findings, { ruleId: rule, wcag: '2.1.1', selector: '#faq' });
      expect(faq.tier).toBe('needs-review');
      expect(findings.every((f) => f.tier !== 'violation')).toBe(true);
    });

    it('leaves the APG versions of the same components to their own contracts', async () => {
      expectNoFinding(await scan('widgets/unmarked-widget-keyboard-ok.html'), {
        ruleId: 'widgets/unmarked-widget-keyboard',
      });
    });
  });

  describe('widgets/drag-keyboard', () => {
    it('finds a list, a board, a slider thumb and a drop zone that only dragging works', async () => {
      const findings = await scan('widgets/drag-keyboard.html');
      const rule = 'widgets/drag-keyboard';
      const order = expectFinding(findings, {
        ruleId: rule,
        wcag: '2.1.1',
        selector: '#running-order',
      });
      expect(order.tier).toBe('likely');
      expect(order.wcag).toContain('2.5.7');
      // The board's handles take focus and say they are draggable, but the keys move nothing.
      const board = expectFinding(findings, { ruleId: rule, wcag: '2.1.1', selector: '#board' });
      expect(board.tier).toBe('likely');
      expect(board.message).toContain('Space ArrowDown Space');
      // One finding for the board, not one per column.
      expectNoFinding(findings, { ruleId: rule, selector: '#col-todo' });
      expect(
        expectFinding(findings, { ruleId: rule, wcag: '2.1.1', selector: '#volume-thumb' }).tier,
      ).toBe('likely');
      expect(
        expectFinding(findings, { ruleId: rule, wcag: '2.1.1', selector: '#floor-plan-drop' }).tier,
      ).toBe('needs-review');
      expect(findings.filter((f) => f.ruleId === rule).every((f) => f.tier !== 'violation')).toBe(
        true,
      );
    });

    it('accepts move buttons, handles that move with the keys, a native slider and a file field', async () => {
      expectNoFinding(await scan('widgets/drag-keyboard-ok.html'), {
        ruleId: 'widgets/drag-keyboard',
      });
    });

    it('finds the list on the 2.5.7 barrier page and accepts its move buttons', async () => {
      expectFinding(await scan('wcag/2-5-7-dragging-movements.html'), {
        ruleId: 'widgets/drag-keyboard',
        wcag: '2.1.1',
        selector: '#task-list',
      });
      expectNoFinding(await scan('wcag/2-5-7-dragging-movements-ok.html'), {
        ruleId: 'widgets/drag-keyboard',
      });
    });
  });

  describe('widgets/consent-banner-keyboard', () => {
    it('finds a cookie wall keyboard users reach only after the page behind it', async () => {
      const findings = await scan('widgets/consent-banner-keyboard.html');
      const f = expectFinding(findings, {
        ruleId: 'widgets/consent-banner-keyboard',
        wcag: '2.4.3',
        selector: '#consent',
      });
      expect(f.tier).toBe('likely');
      expect(f.message).toContain('6 controls hidden behind it');
    });

    it('accepts a banner that comes first in the page', async () => {
      expectNoFinding(await scan('widgets/consent-banner-keyboard-ok.html'), {
        ruleId: 'widgets/consent-banner-keyboard',
      });
    });
  });

  describe('widgets/treegrid-keyboard', () => {
    it('finds a click-only row, a stale aria-expanded and rows Down Arrow never reaches', async () => {
      const findings = await scan('widgets/treegrid-keyboard.html');
      const rule = 'widgets/treegrid-keyboard';
      expect(
        expectFinding(findings, { ruleId: rule, wcag: '2.1.1', selector: '#thread-1' }).tier,
      ).toBe('violation');
      expect(
        expectFinding(findings, { ruleId: rule, wcag: '4.1.2', selector: '#folder-src' }).tier,
      ).toBe('violation');
      expect(
        expectFinding(findings, { ruleId: rule, wcag: '2.1.1', selector: '#budget' }).message,
      ).toContain('#budget-venue');
    });

    it('accepts row focus with Right Arrow and cell-only focus with Enter', async () => {
      expectNoFinding(await scan('widgets/treegrid-keyboard-ok.html'), {
        ruleId: 'widgets/treegrid-keyboard',
      });
    });
  });

  describe('widgets/feed-keyboard', () => {
    it('finds a feed that keeps loading so Tab never reaches the footer', async () => {
      const f = expectFinding(await scan('widgets/feed-keyboard.html'), {
        ruleId: 'widgets/feed-keyboard',
        wcag: '2.1.1',
        selector: '#news',
      });
      expect(f.tier).toBe('likely');
      expect(f.message).toContain('#footer-about');
    });

    it('accepts a feed that loads more only with a button', async () => {
      expectNoFinding(await scan('widgets/feed-keyboard-ok.html'), {
        ruleId: 'widgets/feed-keyboard',
      });
    });
  });

  describe('widgets/widget-relationships', () => {
    it('finds popups, active descendants and tab panels with the wrong roles', async () => {
      const findings = await scan('widgets/widget-relationships.html');
      const rule = 'widgets/widget-relationships';
      for (const selector of ['#shop-search', '#open-share', '#porch-list']) {
        const f = expectFinding(findings, { ruleId: rule, wcag: '4.1.2', selector });
        expect(f.tier, selector).toBe('violation');
      }
      const tabs = expectFinding(findings, { ruleId: rule, selector: '#tab-details' });
      expect(tabs.tier).toBe('likely');
      // One finding for the tablist, not one per tab.
      expectNoFinding(findings, { ruleId: rule, selector: '#tab-weight' });
      // The size listbox's own aria-activedescendant is fine.
      expectNoFinding(findings, { ruleId: rule, selector: '#size-list' });
    });

    it('checks the combobox again with its popup open, and accepts the correct patterns', async () => {
      expect(await scan('widgets/widget-relationships-ok.html')).toEqual([]);
    });
  });

  describe('4.1.2 state seeds (#189 item 4)', () => {
    const byTarget = (findings: Finding[]) =>
      Object.fromEntries(findings.map((f) => [f.target.selector, f]));

    it('finds stale aria-expanded on a menubar item and a menu button, and a stale check mark', async () => {
      const f = byTarget(await scan('widgets/menu-state.html'));
      expect(f['#menu-file']).toMatchObject({
        ruleId: 'widgets/menu-keyboard',
        tier: 'violation',
        wcag: ['4.1.2'],
      });
      expect(f['#sort-button']).toMatchObject({ tier: 'violation', wcag: ['4.1.2'] });
      expect(f['#view-grid']).toMatchObject({
        ruleId: 'widgets/menu-keyboard',
        tier: 'violation',
        wcag: ['4.1.2'],
      });
      expect(f['#view-grid']?.message).toContain('aria-checked stays "false"');
      expect(f['#menu-view']).toBeUndefined();
    });

    it('accepts the correct menubar, menu button and checkable items', async () => {
      expect(await scan('widgets/menu-state-ok.html')).toEqual([]);
    });

    it('finds a stale aria-expanded, an unnamed item and a stale aria-selected in a tree', async () => {
      const f = byTarget(await scan('widgets/tree-state.html'));
      expect(f['#folder-src']).toMatchObject({
        ruleId: 'widgets/tree-keyboard',
        tier: 'violation',
        wcag: ['4.1.2'],
      });
      expect(f['#item-starred']).toMatchObject({ tier: 'violation', wcag: ['4.1.2'] });
      expect(f['#item-license']).toMatchObject({ tier: 'likely', wcag: ['4.1.2'] });
      expect(f['#item-license']?.message).toContain('#item-readme');
    });

    it('accepts the correct tree', async () => {
      expect(await scan('widgets/tree-state-ok.html')).toEqual([]);
    });

    it('finds a stale aria-valuenow and a stale aria-valuetext', async () => {
      const f = byTarget(await scan('widgets/slider-state.html'));
      expect(f['#volume']).toMatchObject({ tier: 'violation', wcag: ['4.1.2'] });
      expect(f['#price-max']).toMatchObject({ tier: 'violation', wcag: ['4.1.2'] });
      expect(f['#price-max']?.message).toContain('aria-valuetext stays "£50"');
    });

    it('accepts the correct sliders', async () => {
      expect(await scan('widgets/slider-state-ok.html')).toEqual([]);
    });

    it('finds a stale aria-checked and a group with no Tab stop', async () => {
      const f = byTarget(await scan('widgets/radio-group-state.html'));
      expect(f['#delivery']).toMatchObject({ tier: 'violation', wcag: ['4.1.2'] });
      expect(f['#gift']).toMatchObject({ tier: 'violation', wcag: ['2.1.1'] });
    });

    it('accepts the correct radio groups', async () => {
      expect(await scan('widgets/radio-group-state-ok.html')).toEqual([]);
    });
  });

  // One test per page (like engine-at's sweep), so a slow page can't time out the whole sweep.
  describe('reports nothing (any tier) on every correct-pattern page', () => {
    const okPages = expectedPages().filter((p) => p.correctPattern);

    it('covers the fixture site', () => {
      expect(okPages.length).toBeGreaterThan(10);
    });

    it.each(okPages.map((p) => p.page))(
      '%s',
      async (page) => {
        const findings = await scan(page);
        expect({ page, findings: findings.map((f) => `${f.ruleId} ${f.target.selector}`) }).toEqual(
          {
            page,
            findings: [],
          },
        );
      },
      120_000,
    );
  });

  describe('raises no violation on barrier pages of other layers that it does not expect', () => {
    const others = expectedPages().filter(
      (p) => !p.correctPattern && !p.page.startsWith('widgets/'),
    );

    it.each(others.map((p) => p.page))(
      '%s',
      async (page) => {
        // A violation is fine when it matches an issue a human auditor logged for that page.
        const issues = (
          JSON.parse(
            readFileSync(join(fixturesExpectedDir(), page.replace(/\.html$/, '.json')), 'utf-8'),
          ) as { issues: Array<{ wcag: string[]; selector: string }> }
        ).issues;
        const violations = (await scan(page)).filter(
          (f) =>
            f.tier === 'violation' &&
            !issues.some(
              (i) =>
                i.wcag.some((sc) => f.wcag.includes(sc)) &&
                i.selector.split(' | ').includes(f.target.selector),
            ),
        );
        expect({
          page,
          violations: violations.map((f) => `${f.ruleId} ${f.target.selector}`),
        }).toEqual({ page, violations: [] });
      },
      120_000,
    );
  });
});
