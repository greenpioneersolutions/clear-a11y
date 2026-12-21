import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Page } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import {
  expectFinding,
  expectNoFinding,
  fixtureHarness,
  seededExpectedFiles,
  type OpenFixtureOptions,
} from '@clear-a11y/test-utils';
import { createAtEngine } from '../src/index.js';
import { readWithVirtualScreenReader } from '../src/lib/virtual-reader.js';

const harness = fixtureHarness();
afterAll(() => harness.close());

const scan = async (path: string, options?: OpenFixtureOptions): Promise<Finding[]> =>
  createAtEngine().run((await harness.open(path, options)).ctx);

const expectedDir = join(import.meta.dirname, '../../../../fixtures/expected');
const expectedPages = (): Array<{ page: string; correctPattern: boolean }> =>
  seededExpectedFiles().map((f) => JSON.parse(readFileSync(f, 'utf-8')));

describe('engine-at (integration)', () => {
  it('reports nothing on the blank fixture page', async () => {
    expect(await scan('blank.html')).toEqual([]);
  });

  describe('time budget (ADR 0026)', () => {
    const reports = async (config?: { budgetMs: number }): Promise<string[]> => {
      const fx = await harness.open('blank.html', config ? { config: { at: config } } : {});
      const seen: string[] = [];
      await createAtEngine().run({ ...fx.ctx, reportIncomplete: (r) => seen.push(r) });
      return seen;
    };

    it('reports the page once when the budget skips probes', async () => {
      expect(await reports({ budgetMs: 1 })).toEqual(['time-budget']);
    });

    it('reports nothing when every probe ran', async () => {
      expect(await reports()).toEqual([]);
    });
  });

  describe('names, roles and states', () => {
    it('finds the disclosure that never exposes aria-expanded', async () => {
      const f = expectFinding(await scan('at/disclosure-no-state.html'), {
        ruleId: 'at/expanded-state-missing',
        selector: '#faq-shipping',
      });
      expect(f.tier).toBe('violation');
      expect(f.wcag).toEqual(['4.1.2']);
      expectFinding(await scan('at/expanded-state-missing.html'), {
        ruleId: 'at/expanded-state-missing',
        selector: '#delivery-toggle',
      });
      expect(await scan('at/expanded-state-missing-ok.html')).toEqual([]);
    });

    it('accepts a popover invoker: the browser exposes its expanded state', async () => {
      // Found by scanning the docs site (Starlight's mobile menu button uses popovertarget).
      expect(
        await scan('at/popover-toggle-ok.html', {
          viewport: { name: 'mobile', width: 320, height: 640 },
        }),
      ).toEqual([]);
    });

    it('finds tabs where no tab is selected', async () => {
      const f = expectFinding(await scan('at/state-missing.html'), {
        ruleId: 'at/state-missing',
        selector: '#plan-tabs',
      });
      expect(f.evidence.axTree).toContain('aria-selected=absent');
      expect(await scan('at/state-missing-ok.html')).toEqual([]);
    });

    it('finds a focusable clickable span without a role', async () => {
      const f = expectFinding(await scan('at/role-missing.html'), {
        ruleId: 'at/role-missing',
        selector: '#in-stock-filter',
      });
      expect(f.tier).toBe('likely');
      expect(f.evidence.axTree).toContain('generic "" (focusable)');
      expect(await scan('at/role-missing-ok.html')).toEqual([]);
    });
  });

  describe('labels', () => {
    it('finds placeholder-only labels, which axe accepts as a name', async () => {
      const f = expectFinding(await scan('static/form-missing-label.html'), {
        ruleId: 'at/placeholder-only-label',
        selector: '#email',
      });
      expect(f.wcag).toContain('3.3.2');
      expect(f.evidence.axTree).toContain('name from placeholder');
      expectFinding(await scan('at/placeholder-only-label.html'), {
        ruleId: 'at/placeholder-only-label',
        selector: '#site-search',
      });
      expect(await scan('at/placeholder-only-label-ok.html')).toEqual([]);
    });

    it('finds a menu whose shown option is its only label (#129)', async () => {
      const f = expectFinding(await scan('at/select-option-only-label.html'), {
        ruleId: 'at/placeholder-only-label',
        selector: '#topic',
      });
      expect(f.wcag).toContain('3.3.2');
      expect(f.message).toContain('"Choose a topic"');
      expect(f.evidence.data).toMatchObject({ shownOption: 'Choose a topic', textBeside: false });
      expect(await scan('at/select-option-only-label-ok.html')).toEqual([]);
    });

    it('finds a visible label missing from the accessible name', async () => {
      const f = expectFinding(await scan('at/label-in-name.html'), {
        ruleId: 'at/label-in-name',
        selector: '#search-button',
      });
      expect(f.evidence.data).toMatchObject({
        visibleLabel: 'Search',
        accessibleName: 'Find products',
      });
      expect(await scan('at/label-in-name-ok.html')).toEqual([]);
    });

    it('reads a label drawn with CSS ::before (#205)', async () => {
      const f = expectFinding(await scan('at/label-in-name-css.html'), {
        ruleId: 'at/label-in-name',
        selector: '#subscribe',
      });
      expect(f.evidence.data).toMatchObject({
        visibleLabel: 'Subscribe',
        accessibleName: 'Join mailing list',
      });
      expect(f.fix).toContain('Suggested name: "Subscribe mailing list"');
    });

    it('finds hidden words that split a name from content (#205)', async () => {
      const f = expectFinding(await scan('at/label-in-name-hidden-words.html'), {
        ruleId: 'at/label-in-name',
        selector: '#buy',
      });
      expect(f.evidence.data).toMatchObject({
        visibleLabel: 'Buy now',
        accessibleName: 'Buy this tent now',
        suggestedName: 'Buy now',
      });
    });

    it('leaves out clipped text, icon-font words and a trailing hint (ACT 2ee8b8 passes, #205)', async () => {
      expect(await scan('at/label-in-name-rendered-ok.html')).toEqual([]);
    });

    it('finds labels in Japanese, Chinese and Thai inside longer names (#205)', async () => {
      expect(await scan('voice/no-match-cjk-ok.html')).toEqual([]);
      expectFinding(await scan('voice/no-match-thai.html'), {
        ruleId: 'at/label-in-name',
        selector: '#home-th',
      });
    });

    it('lets a menu item leave its shown keyboard shortcut out of its name (#205)', async () => {
      expect(await scan('voice/no-match-menu-shortcut-ok.html')).toEqual([]);
    });

    it('finds a field whose aria-label replaces its visible <label> (#205)', async () => {
      expectFinding(await scan('voice/no-match-field-label.html'), {
        ruleId: 'at/label-in-name',
        selector: '#recipe-q',
      });
    });

    it("skips the browser's own fields of labelled date and time inputs (#93)", async () => {
      expect(await scan('at/native-date-time-inputs-ok.html')).toEqual([]);
    });
  });

  describe('form groups, required fields and missing labels (#190 item 2, #201)', () => {
    it('finds fields with no label and no text beside them, and leaves G167 and unlinked text alone', async () => {
      const findings = await scan('at/field-no-label.html');
      for (const selector of ['#site-search', '#review', '#public']) {
        const f = expectFinding(findings, { ruleId: 'at/field-no-label', selector });
        expect(f.tier).toBe('likely');
        expect(f.wcag).toEqual(['3.3.2']);
      }
      expect(
        expectFinding(findings, { ruleId: 'at/field-no-label', selector: '#public' }).evidence.data,
      ).toMatchObject({ place: 'choice', textBeside: false });
      // Visible text above it, just not linked: axe's label rule (4.1.2), not 3.3.2.
      expectNoFinding(findings, { ruleId: 'at/field-no-label', selector: '#town' });
      // A search field with a "Search" button meets 3.3.2 (G167), so no placeholder finding.
      expect(await scan('at/field-no-label-ok.html')).toEqual([]);
    });

    it('finds radio and checkbox groups with no question or group name', async () => {
      const findings = await scan('at/group-not-labelled.html');
      const account = expectFinding(findings, {
        ruleId: 'at/group-not-labelled',
        selector: '#account-group',
      });
      expect(account.tier).toBe('likely');
      expect(account.wcag).toEqual(['1.3.1']);
      expect(account.evidence.data).toMatchObject({
        kind: 'question-not-linked',
        question: 'Do you already have an account with us?',
      });
      const contact = expectFinding(findings, {
        ruleId: 'at/group-not-labelled',
        selector: '#contact-group',
      });
      expect(contact.tier).toBe('likely');
      expect(contact.wcag).toEqual(['3.3.2']);
      expect(contact.evidence.data).toMatchObject({ kind: 'no-question' });
      // Options that read as statements: a person decides.
      const updates = expectFinding(findings, {
        ruleId: 'at/group-not-labelled',
        selector: '#updates-group',
      });
      expect(updates.tier).toBe('needs-review');
      expect(updates.question).toBeTruthy();
      expect(findings.filter((f) => f.ruleId === 'at/group-not-labelled')).toHaveLength(3);
      expect(await scan('at/group-not-labelled-ok.html')).toEqual([]);
    });

    it('finds required markers the code does not expose', async () => {
      const findings = await scan('at/required-not-exposed.html');
      expect(
        expectFinding(findings, { ruleId: 'at/required-not-exposed', selector: '#full-name' }).tier,
      ).toBe('likely');
      // Read as "star" in the name and explained on the page: a person decides.
      expect(
        expectFinding(findings, { ruleId: 'at/required-not-exposed', selector: '#email' }).tier,
      ).toBe('needs-review');
      // A radio group whose legend carries the marker.
      expect(
        expectFinding(findings, { ruleId: 'at/required-not-exposed', selector: '#speed' }).tier,
      ).toBe('likely');
      expect(findings.filter((f) => f.ruleId === 'at/required-not-exposed')).toHaveLength(3);
      expect(await scan('at/required-not-exposed-ok.html')).toEqual([]);
    });

    it('asks about required fields nothing visible marks, and asterisks nothing explains', async () => {
      const findings = await scan('at/required-cue-missing.html');
      for (const selector of ['#name', '#email', '#message']) {
        const f = expectFinding(findings, { ruleId: 'at/required-cue-missing', selector });
        expect(f.tier).toBe('needs-review');
        expect(f.evidence.data).toMatchObject({ reason: 'no-cue' });
      }
      expect(
        expectFinding(findings, { ruleId: 'at/required-cue-missing', selector: '#news-email' })
          .evidence.data,
      ).toMatchObject({ reason: 'asterisk-unexplained' });
      expectNoFinding(findings, { ruleId: 'at/required-cue-missing', selector: '#company' });
      expect(await scan('at/required-cue-missing-ok.html')).toEqual([]);
    });
  });

  describe('text alternatives and link text (deterministic patterns)', () => {
    it('finds alt text that is a file name, a URL or a placeholder', async () => {
      const findings = await scan('at/alt-text-suspicious.html');
      for (const selector of ['#product-photo', '#size-chart', '#review-badge', '#search-submit']) {
        const f = expectFinding(findings, { ruleId: 'at/alt-text-suspicious', selector });
        expect(f.tier).toBe('likely');
      }
      expectFinding(await scan('ai/alt-filename.html'), {
        ruleId: 'at/alt-text-suspicious',
        selector: '#team-photo',
      });
      expect(await scan('at/alt-text-suspicious-ok.html')).toEqual([]);
      expect(await scan('ai/ok.html')).toEqual([]);
    });

    it('finds identical generic links to different places with no context', async () => {
      const findings = await scan('at/link-text-generic.html');
      for (const selector of ['#news-1', '#news-2', '#news-3']) {
        expectFinding(findings, { ruleId: 'at/link-text-generic', selector, wcag: '2.4.4' });
      }
      // A row "header" in a <td> is no context; the column header is the same for both.
      for (const selector of ['#policy-shipping', '#policy-returns']) {
        expectFinding(findings, { ruleId: 'at/link-text-generic', selector });
      }
      const ai = await scan('ai/link-purpose.html');
      expect(ai.filter((f) => f.ruleId === 'at/link-text-generic')).toHaveLength(3);
      expect(await scan('at/link-text-generic-ok.html')).toEqual([]);
    });

    it('finds links with no purpose and no context', async () => {
      const findings = await scan('at/link-purpose-unclear.html');
      const reasons: Record<string, string> = {
        '#promo-more': 'generic-alone',
        '#visit-dot': 'symbols',
        '#sport-read-more': 'hidden-text',
        '#report-continue': 'generic-alone',
      };
      for (const [selector, reason] of Object.entries(reasons)) {
        const f = expectFinding(findings, { ruleId: 'at/link-purpose-unclear', selector });
        expect(f.tier).toBe('likely');
        expect(f.evidence.data?.['reason']).toBe(reason);
      }
      expect(
        expectFinding(findings, { ruleId: 'at/link-purpose-unclear', selector: '#sport-read-more' })
          .evidence.data?.['hiddenText'],
      ).toBe('about the football results');
      // The heading above the arrow is context, so a person decides.
      const arrow = expectFinding(findings, {
        ruleId: 'at/link-purpose-unclear',
        selector: '#next-page',
      });
      expect(arrow.tier).toBe('needs-review');
      expect(arrow.question).toBeTruthy();
      expect(await scan('at/link-purpose-unclear-ok.html')).toEqual([]);
    });

    it('asks about links with the same name and context that go to different places', async () => {
      const findings = await scan('at/link-same-name-different-destination.html');
      const contact = expectFinding(findings, {
        ruleId: 'at/link-same-name-different-destination',
        selector: '#contact-ghent',
      });
      expect(contact.tier).toBe('needs-review');
      expect(contact.question).toBeTruthy();
      expect(contact.evidence.data?.['links']).toEqual(['#contact-ghent', '#contact-leeds']);
      expectFinding(findings, {
        ruleId: 'at/link-same-name-different-destination',
        selector: '#prices-ghent',
      });
      expect(
        findings.filter((f) => f.ruleId === 'at/link-same-name-different-destination'),
      ).toHaveLength(2);
      expect(await scan('at/link-same-name-different-destination-ok.html')).toEqual([]);
    });

    it('leaves a single generic link with context to the AI layer', async () => {
      const findings = await scan('ai/prompt-injection.html');
      expectNoFinding(findings, { ruleId: 'at/link-text-generic' });
      expectNoFinding(findings, { ruleId: 'at/link-purpose-unclear' });
      expectNoFinding(findings, { ruleId: 'at/alt-text-suspicious' });
    });

    it('asks about text alternatives written as instructions to an AI', async () => {
      const findings = await scan('at/alt-text-instructions.html');
      const sources: Record<string, string> = {
        '#hero-jacket': 'alt',
        '#trust-badge': 'svg-title',
        '#sale-banner': 'aria-label',
      };
      for (const [selector, source] of Object.entries(sources)) {
        const f = expectFinding(findings, { ruleId: 'at/alt-text-instructions', selector });
        expect(f.tier).toBe('needs-review');
        expect(f.question).toBeTruthy();
        expect(f.evidence.data?.['source']).toBe(source);
      }
      expectFinding(await scan('ai/prompt-injection.html'), {
        ruleId: 'at/alt-text-instructions',
        selector: '#hero-image',
      });
      expectFinding(await scan('ai/image-set-injection.html'), {
        ruleId: 'at/alt-text-instructions',
        selector: '#lamp-pendant',
      });
      expect(await scan('at/alt-text-instructions-ok.html')).toEqual([]);
    });

    it('asks about charts, diagrams and maps with only a short alt and no long description', async () => {
      const findings = await scan('at/complex-image-no-long-description.html');
      for (const selector of ['#sales-chart', '#org-chart', '#campus-map']) {
        const f = expectFinding(findings, {
          ruleId: 'at/complex-image-no-long-description',
          selector,
        });
        expect(f.tier).toBe('needs-review');
        expect(f.question).toBeTruthy();
      }
      expect(await scan('at/complex-image-no-long-description-ok.html')).toEqual([]);
      // Charts whose alt text gives the data are left alone.
      for (const page of ['ai/image-set-ok.html', 'static/image-alt-ok.html']) {
        expectNoFinding(await scan(page), { ruleId: 'at/complex-image-no-long-description' });
      }
    });
  });

  describe('hidden or missing text alternatives (#191)', () => {
    it('asks about informative images hidden from screen readers', async () => {
      const findings = await scan('at/image-hidden-informative.html');
      const reasons: Record<string, string> = {
        '#opening-hours': 'hidden-with-alt',
        '#award-badge': 'hidden-with-alt',
        '#store-map': 'empty-alt-with-title',
        '#parking-sign': 'empty-alt-with-description',
      };
      for (const [selector, reason] of Object.entries(reasons)) {
        const f = expectFinding(findings, { ruleId: 'at/image-hidden-informative', selector });
        expect(f.tier).toBe('needs-review');
        expect(f.question).toMatch(/\?$/);
        expect(f.evidence.data?.['reason']).toBe(reason);
      }
      expect(await scan('at/image-hidden-informative-ok.html')).toEqual([]);
    });

    it('asks about inline SVG pictures with no text alternative', async () => {
      const findings = await scan('at/svg-no-name.html');
      for (const selector of ['#certification-logo', '#rating-stars']) {
        const f = expectFinding(findings, { ruleId: 'at/svg-no-name', selector });
        expect(f.tier).toBe('needs-review');
      }
      expect(await scan('at/svg-no-name-ok.html')).toEqual([]);
    });

    it('asks about canvases with drawn words and no alternative', async () => {
      const findings = await scan('at/canvas-no-alternative.html');
      const chart = expectFinding(findings, {
        ruleId: 'at/canvas-no-alternative',
        selector: '#orders-chart',
      });
      expect(chart.tier).toBe('needs-review');
      expect(chart.evidence.data?.['drawnText']).toContain('Orders by quarter, 2025');
      expect(
        expectFinding(findings, { ruleId: 'at/canvas-no-alternative', selector: '#score-badge' })
          .evidence.data?.['drawnText'],
      ).toEqual(['Rated 4.8 of 5']);
      expect(await scan('at/canvas-no-alternative-ok.html')).toEqual([]);
    });

    it('asks about CSS background images that may carry information (F3)', async () => {
      const findings = await scan('at/background-image-content.html');
      expect(
        expectFinding(findings, {
          ruleId: 'at/background-image-content',
          selector: '#route-picture',
        }).evidence.data?.['kind'],
      ).toBe('only-content');
      expect(
        expectFinding(findings, { ruleId: 'at/background-image-content', selector: '#night-runs' })
          .evidence.data?.['kind'],
      ).toBe('icon-beside-text');
      expect(await scan('at/background-image-content-ok.html')).toEqual([]);
    });

    it('finds controls named only by an icon-font character', async () => {
      const findings = await scan('at/icon-font-no-name.html');
      const basket = expectFinding(findings, {
        ruleId: 'at/icon-font-no-name',
        selector: '#basket-button',
      });
      expect(basket.tier).toBe('likely');
      expect(basket.evidence.data?.['codePoints']).toEqual(['U+F07A']);
      expectFinding(findings, { ruleId: 'at/icon-font-no-name', selector: '#search-link' });
      expect(await scan('at/icon-font-no-name-ok.html')).toEqual([]);
    });
  });

  describe('status messages and live regions', () => {
    it('finds the add-to-cart confirmation that is not announced', async () => {
      const f = expectFinding(await scan('at/status-message.html'), {
        ruleId: 'at/status-message-not-announced',
        selector: '#cart-status',
      });
      expect(f.evidence.announcement).toBe('nothing announced');
      expectFinding(await scan('at/status-message-not-announced.html'), {
        ruleId: 'at/status-message-not-announced',
        selector: '#save-status',
      });
      expect(await scan('at/status-message-not-announced-ok.html')).toEqual([]);
    });

    it('ignores framework re-renders that rewrite unchanged text', async () => {
      // Found by dogfooding the desktop app (S14): Preact rewrites "0" and "" text nodes.
      expect(await scan('at/status-rerender-ok.html')).toEqual([]);
    });

    it('finds a live region inserted together with its message', async () => {
      const findings = await scan('at/live-region-inserted-with-content.html');
      expectFinding(findings, {
        ruleId: 'at/live-region-inserted-with-content',
        selector: '#coupon-status',
      });
      expectNoFinding(findings, { ruleId: 'at/status-message-not-announced' });
      expect(await scan('at/live-region-inserted-with-content-ok.html')).toEqual([]);
    });
  });

  describe('status messages after typing, changes, late and vanishing messages (4.1.3, #204)', () => {
    it('finds result counts, sort order and characters left shown without an announcement', async () => {
      const findings = await scan('at/status-message-triggers.html');
      for (const selector of ['#search-count', '#sort-status', '#filter-count', '#notes-count']) {
        const f = expectFinding(findings, { ruleId: 'at/status-message-not-announced', selector });
        expect(['input', 'change']).toContain(f.evidence.data?.['action']);
      }
    });

    it('stays quiet when each message is written into a status region', async () => {
      expect(await scan('at/status-message-triggers-ok.html')).toEqual([]);
    });

    it('turns the field probe off with at.probeFields: 0', async () => {
      expectNoFinding(
        await scan('at/status-message-triggers.html', { config: { at: { probeFields: 0 } } }),
        { ruleId: 'at/status-message-not-announced' },
      );
    });

    it('finds a late confirmation, a vanishing toast and a late "loaded" message', async () => {
      const findings = await scan('at/status-message-late.html');
      const late = expectFinding(findings, {
        ruleId: 'at/status-message-not-announced',
        selector: '#save-toast',
      });
      expect(late.evidence.data?.['shownAtMs']).toBeGreaterThan(1_500);
      const gone = findings.find(
        (f) =>
          f.ruleId === 'at/status-message-not-announced' &&
          f.evidence.data?.['text'] === 'Invite link copied',
      );
      expect(gone?.evidence.data?.['hiddenAtMs']).toEqual(expect.any(Number));
      expectFinding(findings, {
        ruleId: 'at/status-message-not-announced',
        selector: '#load-status',
      });
      expectFinding(findings, { ruleId: 'at/message-disappears-too-quickly' });
    });

    it('stays quiet when late messages go into status regions', async () => {
      expect(await scan('at/status-message-late-ok.html')).toEqual([]);
    });

    it('finds a message when only something unrelated was announced, or a hidden region', async () => {
      const findings = await scan('at/status-message-unmatched.html');
      const other = expectFinding(findings, {
        ruleId: 'at/status-message-not-announced',
        selector: '#favourite-status',
      });
      expect(other.evidence.data?.['reason']).toBe('other-announced');
      const hidden = expectFinding(findings, {
        ruleId: 'at/status-message-not-announced',
        selector: '#share-toast',
      });
      expect(hidden.evidence.data?.['reason']).toBe('hidden-region');
      expect(await scan('at/status-message-unmatched-ok.html')).toEqual([]);
    });

    it('asks about a live region where only the number inside its sentence is read', async () => {
      const f = expectFinding(await scan('at/status-message-partial.html'), {
        ruleId: 'at/status-message-partial',
        selector: '#basket-line',
      });
      expect(f.tier).toBe('needs-review');
      expect(f.evidence.data?.['spoken']).toBe('3');
      expect(await scan('at/status-message-partial-ok.html')).toEqual([]);
    });

    it("takes a hint that is the focused button's own description as announced (PR #296)", async () => {
      expect(await scan('at/status-message-described-ok.html')).toEqual([]);
    });

    it('finds an error, log entries and an aria-live="off" count shown silently (ARIA19, ARIA23, F103)', async () => {
      const findings = await scan('at/status-message-techniques.html');
      for (const selector of ['#renew-message', '#roll-1', '#copies-message'])
        expectFinding(findings, { ruleId: 'at/status-message-not-announced', selector });
      expect(await scan('at/status-message-techniques-ok.html')).toEqual([]);
    });

    it('asks about a routine message in role="alert" and a time warning in role="status"', async () => {
      const findings = await scan('at/status-message-politeness.html');
      const routine = expectFinding(findings, {
        ruleId: 'at/status-message-politeness',
        selector: '#basket-alert',
      });
      expect(routine.tier).toBe('needs-review');
      expect(routine.evidence.data?.['urgency']).toBe('routine');
      expect(routine.question).toMatch(/\?$/);
      const urgent = expectFinding(findings, {
        ruleId: 'at/status-message-politeness',
        selector: '#hold-warning',
      });
      expect(urgent.evidence.data?.['urgency']).toBe('urgent');
      expect(await scan('at/status-message-politeness-ok.html')).toEqual([]);
    });
  });

  describe('messages that disappear too quickly (2.2.1, #143)', () => {
    it('finds a notice shown on focus and a toast that vanish before they can be read', async () => {
      const findings = await scan('at/message-disappears-too-quickly.html');
      const notice = expectFinding(findings, {
        ruleId: 'at/message-disappears-too-quickly',
        selector: '#time-notice',
      });
      expect(notice.tier).toBe('likely');
      expect(notice.wcag).toEqual(['2.2.1']);
      expect(notice.evidence.data).toMatchObject({ action: 'focus', trigger: '#visit-reference' });
      expect(notice.evidence.data?.['visibleMs']).toBeLessThan(2_000);
      // The toast is added to, and removed from, a status region: the region is the message.
      const toast = expectFinding(findings, {
        ruleId: 'at/message-disappears-too-quickly',
        selector: '#toast-area',
      });
      expect(toast.evidence.data).toMatchObject({ action: 'press', inLiveRegion: true });
      expect(toast.evidence.announcement).toBe('Booking code copied to your clipboard');
      expect(findings.filter((f) => f.ruleId === 'at/message-disappears-too-quickly')).toHaveLength(
        2,
      );
    });

    it('accepts messages that stay, loading text, a toast that stays its reading time and a view the user moved on', async () => {
      // The page's question card shows "Your answer: Yes" and then the next question replaces
      // the card: the user moved on, so it is not a time limit (SC 2.2.1).
      expect(await scan('at/message-disappears-too-quickly-ok.html')).toEqual([]);
    });

    it('turns off with at.transientMessages: 0', async () => {
      expectNoFinding(
        await scan('at/message-disappears-too-quickly.html', {
          config: { at: { transientMessages: 0 } },
        }),
        { ruleId: 'at/message-disappears-too-quickly' },
      );
    });
  });

  describe('form errors (engine submits the form itself in the default state)', () => {
    it('finds silent, unassociated errors on the sign-up form', async () => {
      const findings = await scan('states/form-errors.html');
      const announced = expectFinding(findings, {
        ruleId: 'at/error-not-announced',
        selector: '#email-error',
      });
      expect(announced.evidence.announcement).toBe('nothing announced');
      expectFinding(findings, { ruleId: 'at/error-not-associated', selector: '#email' });
      expectFinding(findings, { ruleId: 'at/error-not-associated', selector: '#password' });
      expectNoFinding(findings, { ruleId: 'at/error-not-identified' });
    });

    it('finds each form error barrier and passes its correct pattern', async () => {
      expectFinding(await scan('at/error-not-announced.html'), {
        ruleId: 'at/error-not-announced',
      });
      expect(await scan('at/error-not-announced-ok.html')).toEqual([]);

      const assoc = await scan('at/error-not-associated.html');
      expectFinding(assoc, { ruleId: 'at/error-not-associated', selector: '#card-number' });
      expectNoFinding(assoc, { ruleId: 'at/error-not-announced' });
      expect(await scan('at/error-not-associated-ok.html')).toEqual([]);

      const ident = expectFinding(await scan('at/error-not-identified.html'), {
        ruleId: 'at/error-not-identified',
        selector: '#postcode',
      });
      expect(ident.tier).toBe('violation');
      expect(await scan('at/error-not-identified-ok.html')).toEqual([]);
    });

    it('replays a form-invalid state from the state explorer with the recorder watching', async () => {
      const replay = async (page: Page) => {
        await page.locator('#signup button[type=submit]').click();
      };
      const stateMeta = { kind: 'form-invalid', triggerSelector: '#signup', replay };
      const findings = await scan('states/form-errors.html', {
        state: 'form-invalid#signup',
        stateMeta,
      });
      const f = expectFinding(findings, { ruleId: 'at/error-not-announced' });
      expect(f.page.state).toBe('form-invalid#signup');
      expectFinding(findings, { ruleId: 'at/error-not-associated', selector: '#email' });

      const ok = await scan('states/ok.html', { state: 'form-invalid#signup', stateMeta });
      expect(ok).toEqual([]);
    });
  });

  describe('media, input purpose and pointer/keyboard interactions (wcag/)', () => {
    it('asks about captions, transcripts and audio descriptions', async () => {
      const captions = expectFinding(await scan('wcag/1-2-2-captions.html'), {
        ruleId: 'at/media-captions-missing',
        selector: '#product-tour',
      });
      expect(captions.tier).toBe('needs-review');
      expect(captions.question).toMatch(/\?$/);
      const live = expectFinding(await scan('wcag/1-2-4-live-captions.html'), {
        ruleId: 'at/media-captions-missing',
        selector: '#live-keynote',
      });
      expect(live.wcag).toEqual(['1.2.4']);
      expect(
        expectFinding(await scan('wcag/1-2-1-audio-only.html'), {
          ruleId: 'at/media-alternative-missing',
          selector: '#episode-12',
        }).wcag,
      ).toEqual(['1.2.1']);
      expect(
        expectFinding(await scan('wcag/1-2-3-media-alternative.html'), {
          ruleId: 'at/media-alternative-missing',
        }).wcag,
      ).toContain('1.2.3');
      expect(
        expectFinding(await scan('wcag/1-2-5-audio-description.html'), {
          ruleId: 'at/media-alternative-missing',
        }).wcag,
      ).toEqual(['1.2.5']);
      for (const ok of ['1-2-1-audio-only', '1-2-2-captions', '1-2-3-media-alternative'])
        expect(await scan(`wcag/${ok}-ok.html`)).toEqual([]);
      expect(await scan('wcag/1-2-4-live-captions-ok.html')).toEqual([]);
      expect(await scan('wcag/1-2-5-audio-description-ok.html')).toEqual([]);
    });

    it('finds autoplaying sound with no way to stop it', async () => {
      const findings = await scan('wcag/1-4-2-audio-control.html');
      expect(findings.map((f) => f.ruleId)).toEqual(['at/audio-autoplay-no-control']);
      expect(findings[0]!.tier).toBe('likely');
      expect(await scan('wcag/1-4-2-audio-control-ok.html')).toEqual([]);
    });

    it('finds personal-data fields without autocomplete tokens', async () => {
      const findings = await scan('wcag/1-3-5-input-purpose.html');
      expect(findings.map((f) => f.target.selector).sort()).toEqual([
        '#email',
        '#full-name',
        '#phone',
      ]);
      expect(findings.every((f) => f.ruleId === 'at/autocomplete-missing')).toBe(true);
      expect(await scan('wcag/1-3-5-input-purpose-ok.html')).toEqual([]);
    });

    it('reads more purposes, split fields, password and number fields (1.3.5)', async () => {
      const findings = await scan('wcag/1-3-5-input-purpose-more.html');
      const expected = Object.fromEntries(
        findings.map((f) => [
          f.target.selector,
          (f.evidence.data as { expected: string }).expected,
        ]),
      );
      expect(expected).toMatchObject({
        '#title': 'honorific-prefix',
        '#county': 'address-level1',
        '#dob-day': 'bday-day',
        '#dob-year': 'bday-year',
        '#new-password': 'new-password',
        '#card-number': 'cc-number',
        '#exp-month': 'cc-exp-month',
      });
      expect(await scan('wcag/1-3-5-input-purpose-more-ok.html')).toEqual([]);
    });

    it('asks about autocomplete="off" on personal-data fields', async () => {
      const findings = await scan('wcag/1-3-5-input-purpose-off.html');
      expect(findings.map((f) => f.target.selector).sort()).toEqual(['#email', '#full-name']);
      expect(findings.every((f) => f.tier === 'needs-review' && f.question)).toBe(true);
      expect(await scan('wcag/1-3-5-input-purpose-off-ok.html')).toEqual([]);
    });

    it('stays quiet on settings fields that are not about the user (1.3.5)', async () => {
      expect(await scan('wcag/1-3-5-input-purpose-settings-ok.html')).toEqual([]);
    });

    it('reports tokens that name the wrong purpose (F107)', async () => {
      const findings = await scan('at/autocomplete-wrong-purpose.html');
      expect(findings.map((f) => f.target.selector).sort()).toEqual([
        '#first-name',
        '#last-name',
        '#phone',
        '#postcode',
      ]);
      expect(findings.every((f) => f.ruleId === 'at/autocomplete-wrong-purpose')).toBe(true);
      expect(await scan('at/autocomplete-wrong-purpose-ok.html')).toEqual([]);
    });

    it('reads fields inside web components and tokens that never reach them (1.3.5)', async () => {
      const findings = await scan('at/autocomplete-shadow.html');
      expect(findings.map((f) => f.target.selector).sort()).toEqual([
        '#email >>> #field',
        '#full-name >>> #field',
        '#phone >>> #field',
      ]);
      expect(findings.every((f) => f.ruleId === 'at/autocomplete-missing')).toBe(true);
      expect(findings.every((f) => f.tier === 'likely')).toBe(true);
      const email = findings.find((f) => f.target.selector === '#email >>> #field')!;
      expect(email.evidence.data).toMatchObject({ expected: 'email', hostAutocomplete: 'email' });
      expect(email.message).toContain('<text-field>');
      const phone = findings.find((f) => f.target.selector === '#phone >>> #field')!;
      expect(phone.evidence.data).toMatchObject({ expected: 'tel' });
      expect(await scan('at/autocomplete-shadow-ok.html')).toEqual([]);
    });

    it('reports tokens that contradict each other (1.3.5)', async () => {
      const findings = await scan('at/autocomplete-conflict.html');
      expect(findings.map((f) => f.target.selector).sort()).toEqual([
        '#bill-postcode',
        '#exp-year',
      ]);
      expect(findings.every((f) => f.ruleId === 'at/autocomplete-conflict')).toBe(true);
      expect(findings.every((f) => f.tier === 'likely')).toBe(true);
      expect(
        findings.find((f) => f.target.selector === '#bill-postcode')!.evidence.data,
      ).toMatchObject({ conflict: 'mixed-sections', expected: 'billing postal-code' });
      expect(findings.find((f) => f.target.selector === '#exp-year')!.evidence.data).toMatchObject({
        expected: 'cc-exp-year',
      });
      expect(await scan('at/autocomplete-conflict-ok.html')).toEqual([]);
    });

    it('stays quiet on fields that are not about the user (1.3.5)', async () => {
      expect(await scan('wcag/1-3-5-input-purpose-not-personal-ok.html')).toEqual([]);
    });

    it('reads German, French and Spanish labels', async () => {
      for (const lang of ['de', 'fr', 'es']) {
        const findings = await scan(`wcag/1-3-5-input-purpose-${lang}.html`);
        expect(findings.length).toBeGreaterThanOrEqual(7);
        expect(findings.every((f) => f.ruleId === 'at/autocomplete-missing')).toBe(true);
        expect(await scan(`wcag/1-3-5-input-purpose-${lang}-ok.html`)).toEqual([]);
      }
    });

    it('finds a password field that blocks paste', async () => {
      const f = expectFinding(await scan('wcag/3-3-8-accessible-authentication.html'), {
        ruleId: 'at/auth-paste-blocked',
        selector: '#password',
      });
      expect(f.evidence.data).toMatchObject({ pasteBlocked: true });
      expect(await scan('wcag/3-3-8-accessible-authentication-ok.html')).toEqual([]);
    });

    it('finds single-character shortcuts by pressing keys with nothing focused', async () => {
      const f = expectFinding(await scan('wcag/2-1-4-character-key-shortcuts.html'), {
        ruleId: 'at/character-key-shortcut',
        selector: 'html',
      });
      const keys = (f.evidence.data?.['keys'] as Array<{ key: string }>).map((k) => k.key);
      expect(keys).toEqual(expect.arrayContaining(['j', 'k', 's']));
      expect(await scan('wcag/2-1-4-character-key-shortcuts-ok.html')).toEqual([]);
    });

    it('presses punctuation shortcuts and tries the controls on the page (#141)', async () => {
      const f = expectFinding(await scan('wcag/2-1-4-character-key-shortcuts-symbol.html'), {
        ruleId: 'at/character-key-shortcut',
        selector: 'html',
      });
      const keys = (f.evidence.data?.['keys'] as Array<{ key: string }>).map((k) => k.key);
      expect(keys).toEqual(expect.arrayContaining(['+', '-']));
      // "Show keyboard hints" sounds like a shortcut setting and was tried; it doesn't stop them.
      // "Show room names" isn't about shortcuts, so it is never credited or tried.
      expect(f.evidence.data?.['controlsTried']).toEqual(['Show keyboard hints']);
      // A "Keyboard shortcuts" disclosure holds a working off switch and an Alt remap.
      expect(await scan('wcag/2-1-4-character-key-shortcuts-settings-ok.html')).toEqual([]);
    });

    it('finds actions that fire on pointer down', async () => {
      const findings = await scan('wcag/2-5-2-pointer-cancellation.html');
      expect(findings.map((f) => f.target.selector).sort()).toEqual([
        '#delete-home',
        '#delete-work',
      ]);
      expect(await scan('wcag/2-5-2-pointer-cancellation-ok.html')).toEqual([]);
    });

    it('asks about motion listeners and drag-only interactions', async () => {
      expectFinding(await scan('wcag/2-5-4-motion-actuation.html'), {
        ruleId: 'at/motion-actuation',
        selector: 'html',
      });
      expect(await scan('wcag/2-5-4-motion-actuation-ok.html')).toEqual([]);
      expectFinding(await scan('wcag/2-5-7-dragging-movements.html'), {
        ruleId: 'at/drag-without-alternative',
        selector: '#task-list',
      });
      expectFinding(await scan('wcag/2-5-1-pointer-gestures.html'), {
        ruleId: 'at/drag-without-alternative',
        selector: '#gallery',
      });
      expect(await scan('wcag/2-5-7-dragging-movements-ok.html')).toEqual([]);
      // Carousel Next buttons hide what they showed but never bring the first slide back: not a
      // disclosure, so no expanded-state finding either.
      expect(await scan('wcag/2-5-1-pointer-gestures-ok.html')).toEqual([]);
    });
  });

  describe('virtual screen reader', () => {
    const VIRTUAL = new Set([
      'at/reading-order',
      'at/heading-outline',
      'at/landmark-navigation',
      'at/announcement-redundant',
      'at/announcement-order',
    ]);
    const virtual = async (page: string, options?: OpenFixtureOptions) =>
      (await scan(page, options))
        .filter((f) => VIRTUAL.has(f.ruleId))
        .map((f) => `${f.ruleId} ${f.target.selector} ${f.tier} [${f.wcag.join(',')}]`);

    it.each([
      // Numbered steps read out of sequence: the change of meaning is clear, so likely.
      ['at/reading-order.html', ['at/reading-order #return-steps likely [1.3.2]']],
      // Floats and absolute positioning, compared by where the boxes are on screen.
      [
        'at/reading-order-float.html',
        [
          'at/reading-order #care-steps needs-review [1.3.2]',
          'at/reading-order #offer needs-review [1.3.2]',
        ],
      ],
      ['at/reading-order-float-ok.html', []],
      [
        'at/heading-outline.html',
        [
          'at/heading-outline #specs-heading needs-review [1.3.1]',
          'at/heading-outline #reviews-heading likely [1.3.1,2.4.6]',
        ],
      ],
      ['at/landmark-navigation.html', ['at/landmark-navigation #footer-nav needs-review [1.3.1]']],
      [
        'at/announcement-redundant.html',
        [
          'at/announcement-redundant #basket-link needs-review [1.1.1]',
          'at/announcement-redundant #photo-jane needs-review [1.1.1]',
        ],
      ],
      ['at/announcement-order.html', ['at/announcement-order #deal-lamp likely [1.3.2]']],
    ])('finds the seeded barrier on %s', async (page, expected) => {
      expect((await virtual(page)).sort()).toEqual([...expected].sort());
    });

    it('carries what the screen reader would say as evidence, and is never a violation', async () => {
      const findings = (await scan('at/reading-order.html')).filter((f) => VIRTUAL.has(f.ruleId));
      const [f] = findings;
      expect(f?.evidence.announcement).toBe(
        'Step 3: Drop the parcel at any post office. / Step 2: Print the label we email you. / Step 1: Choose the item and the reason for returning it.',
      );
      expect(f?.evidence.data).toMatchObject({
        source: 'virtual-screen-reader',
        reorderedBy: 'flex-direction: column-reverse',
      });
      expect(f?.question).toBeUndefined();
      const float = (await scan('at/reading-order-float.html')).find(
        (x) => x.ruleId === 'at/reading-order' && x.target.selector === '#care-steps',
      );
      expect(float?.evidence.data).toMatchObject({
        reorderedBy: 'float: right',
        spokenOrder: ['Moisturise', 'Exfoliate', 'Cleanse'],
        visualOrder: ['Cleanse', 'Exfoliate', 'Moisturise'],
      });
      expect(float?.question).toMatch(/\?$/);
      const order = (await scan('at/announcement-order.html')).find(
        (x) => x.ruleId === 'at/announcement-order',
      );
      expect(order?.evidence.announcement).toBe('link, Desk lamp Save 20%');
      expect(order?.evidence.data).toMatchObject({
        spokenParts: ['Desk lamp', 'Save 20%'],
        visualParts: ['Save 20%', 'Desk lamp'],
      });
    });

    it('can be turned off', async () => {
      expect(
        await virtual('at/heading-outline.html', {
          config: { at: { virtualScreenReader: false } },
        }),
      ).toEqual([]);
    });

    it('reads a page whose Content-Security-Policy forbids inline scripts', async () => {
      const fx = await harness.open('blank.html');
      await fx.page.setContent(`<!doctype html><html lang="en"><head><title>CSP</title>
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
        </head><body><nav></nav><nav></nav><main><h1>Shop</h1></main></body></html>`);
      const findings = await createAtEngine().run(fx.ctx);
      expect(findings.map((f) => f.ruleId)).toContain('at/landmark-navigation');
    });

    // #88: the reader's cursor stops moving on a page with nothing to read, and wraps inside
    // an open modal dialog; neither ever says "end of document", so both used to hit the cap.
    describe('ends the reading when the cursor stops moving or wraps (#88)', () => {
      const NOTHING_TO_READ = `<!doctype html><html lang="en"><head><title>Empty</title></head>
        <body><title></title></body></html>`;
      const OPEN_MODAL = `<!doctype html><html lang="en"><head><title>Modal</title></head><body>
        <div role="dialog" aria-modal="true" aria-label="Sign in">
          <label>Email <input></label><button>Close</button>
        </div>
        <p>Behind the dialog.</p></body></html>`;

      const read = async (html: string) => {
        const fx = await harness.open('blank.html');
        await fx.page.setContent(html);
        return { fx, reading: await readWithVirtualScreenReader(fx.page, { maxStops: 1_500 }) };
      };

      it('reads a page with nothing to read once and stops', async () => {
        const { reading } = await read(NOTHING_TO_READ);
        expect(reading.truncated).toBe(false);
        expect(reading.items.map((i) => i.phrase)).toEqual(['document']);
      });

      it('reads an open modal dialog once and stops at its end', async () => {
        const { reading } = await read(OPEN_MODAL);
        expect(reading.truncated).toBe(false);
        const phrases = reading.items.map((i) => i.phrase);
        expect(phrases.filter((p) => p.startsWith('dialog, Sign in'))).toHaveLength(1);
        expect(phrases.at(-1)).toMatch(/^end of dialog, Sign in/);
      });

      it.each([
        ['nothing to read', NOTHING_TO_READ],
        ['an open modal dialog', OPEN_MODAL],
      ])('reports no cap on a page with %s', async (_, html) => {
        const fx = await harness.open('blank.html');
        await fx.page.setContent(html);
        const seen: string[] = [];
        await createAtEngine().run({ ...fx.ctx, reportIncomplete: (r) => seen.push(r) });
        expect(seen).toEqual([]);
      });

      it('still reports cap when a page really is longer than the limit', async () => {
        const fx = await harness.open('blank.html', { config: { at: { virtualMaxStops: 5 } } });
        await fx.page.setContent(`<!doctype html><html lang="en"><head><title>Long</title></head>
          <body><main>${'<p>Line</p>'.repeat(20)}</main></body></html>`);
        const seen: string[] = [];
        await createAtEngine().run({ ...fx.ctx, reportIncomplete: (r) => seen.push(r) });
        expect(seen).toContain('cap');
      });
    });
  });

  describe('structure shown only by styling (1.3.1)', () => {
    it('finds text styled as headings, and leaves real headings and bold text alone', async () => {
      const findings = await scan('at/fake-heading.html');
      for (const selector of ['#plots-title', '#water-title']) {
        const f = expectFinding(findings, { ruleId: 'at/fake-heading', selector });
        expect(f.tier).toBe('needs-review');
        expect(f.question).toBeTruthy();
      }
      expect(findings.filter((f) => f.ruleId === 'at/fake-heading')).toHaveLength(2);
      expect(await scan('at/fake-heading-ok.html')).toEqual([]);
    });

    it('finds bullet lines split by <br> and numbered paragraphs, and leaves real lists alone', async () => {
      const findings = await scan('at/fake-list.html');
      const bullets = expectFinding(findings, { ruleId: 'at/fake-list', selector: '#ingredients' });
      expect(bullets.tier).toBe('likely');
      expect(bullets.evidence.data?.['items']).toEqual([
        '• 100 g plain flour',
        '• 2 large eggs',
        '• 300 ml milk',
      ]);
      const steps = expectFinding(findings, { ruleId: 'at/fake-list', selector: '#method' });
      expect(steps.evidence.data?.['marker']).toBe('1.');
      expect(await scan('at/fake-list-ok.html')).toEqual([]);
    });

    it('finds header rows made of <td> cells, in <thead>, bold or shaded', async () => {
      const findings = await scan('at/table-header-not-marked.html');
      const thead = expectFinding(findings, {
        ruleId: 'at/table-header-not-marked',
        selector: '#sessions',
      });
      expect(thead.tier).toBe('likely');
      expect(thead.evidence.data?.['reason']).toBe('thead');
      const shaded = expectFinding(findings, {
        ruleId: 'at/table-header-not-marked',
        selector: '#prices',
      });
      expect(shaded.evidence.data?.['reason']).toBe('background');
      // The known seeded miss (PROGRESS.md): a bold first row of <td>.
      expectFinding(await scan('wcag/1-3-1-info-relationships.html'), {
        ruleId: 'at/table-header-not-marked',
        selector: '#delivery-table',
      });
      expect(await scan('at/table-header-not-marked-ok.html')).toEqual([]);
    });

    it('finds a first column of row names made of <td> cells, bold or shaded (F91)', async () => {
      const findings = await scan('at/row-header-not-marked.html');
      const bold = expectFinding(findings, {
        ruleId: 'at/row-header-not-marked',
        selector: '#fares',
      });
      expect(bold.tier).toBe('likely');
      expect(bold.evidence.data?.['reason']).toBe('bold');
      expect(bold.evidence.data?.['rowHeaders']).toEqual(['Adult', 'Child', 'Family']);
      const shaded = expectFinding(findings, {
        ruleId: 'at/row-header-not-marked',
        selector: '#timetable',
      });
      expect(shaded.evidence.data?.['reason']).toBe('background');
      expect(await scan('at/row-header-not-marked-ok.html')).toEqual([]);
    });

    it('finds header cells with no text over data cells', async () => {
      const findings = await scan('at/table-header-empty.html');
      const actions = expectFinding(findings, {
        ruleId: 'at/table-header-empty',
        selector: '#orders-actions',
      });
      expect(actions.tier).toBe('likely');
      expect(actions.evidence.data?.['cells']).toBe(2);
      expectFinding(findings, { ruleId: 'at/table-header-empty', selector: '#stock-head' });
      expect(findings.filter((f) => f.ruleId === 'at/table-header-empty')).toHaveLength(2);
      expect(await scan('at/table-header-empty-ok.html')).toEqual([]);
    });

    it('finds a table inside a header cell, and leaves one inside a data cell alone', async () => {
      const f = expectFinding(await scan('at/table-header-nested-table.html'), {
        ruleId: 'at/table-header-nested-table',
        selector: '#holiday-head',
      });
      expect(f.tier).toBe('likely');
      expect(await scan('at/table-header-nested-table-ok.html')).toEqual([]);
    });

    it('finds an ARIA column header with no cells under it (ACT d0f69e)', async () => {
      const findings = await scan('at/column-header-no-cells.html');
      const f = expectFinding(findings, {
        ruleId: 'at/column-header-no-cells',
        selector: '#checkout-head',
      });
      expect(f.tier).toBe('likely');
      expect(f.target.name).toBe('Check-out');
      expect(findings.filter((x) => x.ruleId === 'at/column-header-no-cells')).toHaveLength(1);
      expect(await scan('at/column-header-no-cells-ok.html')).toEqual([]);
    });

    it('asks about layout tables that carry <th>, <caption> or summary (F46)', async () => {
      const findings = await scan('at/layout-table-header-markup.html');
      const signup = expectFinding(findings, {
        ruleId: 'at/layout-table-header-markup',
        selector: '#signup-layout',
      });
      expect(signup.tier).toBe('needs-review');
      expect(signup.question).toBeTruthy();
      expect(signup.evidence.data?.['reason']).toBe('layout-signals');
      const banner = expectFinding(findings, {
        ruleId: 'at/layout-table-header-markup',
        selector: '#season-banner',
      });
      expect(banner.evidence.data?.['reason']).toBe('single-cell');
      const visit = expectFinding(findings, {
        ruleId: 'at/layout-table-header-markup',
        selector: '#visit-layout',
      });
      expect(visit.evidence.data).toMatchObject({ reason: 'presentation', markup: ['<caption>'] });
      expect(await scan('at/layout-table-header-markup-ok.html')).toEqual([]);
    });

    it('finds field hints the field does not reference, and accepts linked hints', async () => {
      const findings = await scan('at/hint-not-associated.html');
      const postcode = expectFinding(findings, {
        ruleId: 'at/hint-not-associated',
        selector: '#card-postcode',
      });
      expect(postcode.tier).toBe('needs-review');
      expect(postcode.evidence.data?.['hint']).toBe('For example, AB1 2CD');
      expectFinding(findings, { ruleId: 'at/hint-not-associated', selector: '#card-pin' });
      expect(await scan('at/hint-not-associated-ok.html')).toEqual([]);
    });

    it('finds words inserted with CSS, once per text, and leaves decoration alone', async () => {
      const findings = await scan('at/css-generated-content.html');
      const opening = expectFinding(findings, {
        ruleId: 'at/css-generated-content',
        selector: '#opening',
      });
      expect(opening.tier).toBe('needs-review');
      expect(opening.evidence.data?.['text']).toBe('8am, seven days a week');
      const vegan = expectFinding(findings, {
        ruleId: 'at/css-generated-content',
        selector: '#soup',
      });
      expect(vegan.evidence.data?.['elements']).toHaveLength(2);
      expect(findings.filter((f) => f.ruleId === 'at/css-generated-content')).toHaveLength(2);
      expect(await scan('at/css-generated-content-ok.html')).toEqual([]);
    });
  });

  describe('meaningful sequence in the text itself (1.3.2, #199)', () => {
    it('finds words spelled with spaces between their letters (F32)', async () => {
      const findings = await scan('at/spaced-letters.html');
      const sale = expectFinding(findings, {
        ruleId: 'at/spaced-letters',
        selector: '#sale-banner',
      });
      expect(sale.tier).toBe('likely');
      expect(sale.evidence.data).toMatchObject({ text: 'S A L E', word: 'SALE' });
      const menu = expectFinding(findings, {
        ruleId: 'at/spaced-letters',
        selector: '#menu-heading',
      });
      expect(menu.evidence.data?.['word']).toBe('MENU');
      expect(await scan('at/spaced-letters-ok.html')).toEqual([]);
    });

    it('asks about tables and columns made of spaces (F33, F34)', async () => {
      const findings = await scan('at/whitespace-layout.html');
      const times = expectFinding(findings, {
        ruleId: 'at/whitespace-layout',
        selector: '#opening-times',
      });
      expect(times.tier).toBe('needs-review');
      expect(times.question).toBeTruthy();
      expect(times.evidence.data).toMatchObject({ kind: 'table', columns: [12, 20] });
      const columns = expectFinding(findings, {
        ruleId: 'at/whitespace-layout',
        selector: '#library-columns',
      });
      expect(columns.evidence.data?.['kind']).toBe('columns');
      expect(await scan('at/whitespace-layout-ok.html')).toEqual([]);
    });

    it('asks about layout tables that break a sentence or numbered steps read row by row (F49)', async () => {
      const findings = await scan('at/layout-table-reading-order.html');
      const news = expectFinding(findings, {
        ruleId: 'at/layout-table-reading-order',
        selector: '#news-layout',
      });
      expect(news.tier).toBe('needs-review');
      expect(news.evidence.data).toMatchObject({
        kind: 'sentence',
        linearReading: [
          'The village fete returns on Saturday with a dog show, a cake stall and',
          'Parking',
          'a tug of war between the two pubs. Entry is free.',
          'Park in the school field from 9am.',
        ],
      });
      const tea = expectFinding(findings, {
        ruleId: 'at/layout-table-reading-order',
        selector: '#tea-steps',
      });
      expect(tea.evidence.data?.['kind']).toBe('steps');
      expect(await scan('at/layout-table-reading-order-ok.html')).toEqual([]);
    });

    it('asks about columns built from floats row by row, so a headline is read before its story (F1)', async () => {
      const findings = await scan('at/reading-order-float-columns.html');
      const news = expectFinding(findings, {
        ruleId: 'at/reading-order',
        selector: '#news-stories',
      });
      expect(news.tier).toBe('needs-review');
      expect(news.wcag).toEqual(['1.3.2']);
      expect(news.question).toMatch(/\?$/);
      expect(news.evidence.data).toMatchObject({
        reorderedBy: 'float (columns built row by row)',
        columns: 2,
        spokenOrder: [
          'Heat wave linked to hot weather',
          'Man gets nine months for stealing a violin',
          expect.stringMatching(/^After three years/),
          expect.stringMatching(/^The thief/),
        ],
        visualOrder: [
          'Heat wave linked to hot weather',
          expect.stringMatching(/^After three years/),
          'Man gets nine months for stealing a violin',
          expect.stringMatching(/^The thief/),
        ],
      });
      const ok = await scan('at/reading-order-float-columns-ok.html');
      expect(ok.filter((f) => f.ruleId === 'at/reading-order')).toEqual([]);
    });
  });

  describe('content language', () => {
    it('finds an English page whose <html lang> says German', async () => {
      const findings = await scan('at/page-language-mismatch.html');
      const f = expectFinding(findings, {
        ruleId: 'at/page-language-mismatch',
        selector: 'html',
      });
      expect(f.tier).toBe('likely');
      expect(f.wcag).toEqual(['3.1.1']);
      expect(f.evidence.data).toMatchObject({ declared: 'de', detected: 'en' });
      expect(findings.filter((x) => x.ruleId === 'at/part-language-mismatch')).toEqual([]);
      expect(await scan('at/page-language-mismatch-ok.html')).toEqual([]);
    });

    it('finds passages marked with the wrong lang or none, and leaves a mixed page alone', async () => {
      const findings = await scan('at/part-language-mismatch.html');
      const motto = expectFinding(findings, {
        ruleId: 'at/part-language-mismatch',
        selector: '#motto',
      });
      expect(motto.evidence.data).toMatchObject({ declared: 'it', detected: 'de' });
      const notice = expectFinding(findings, {
        ruleId: 'at/part-language-mismatch',
        selector: '#notice-es',
      });
      expect(notice.evidence.data).toMatchObject({ declared: 'en', detected: 'es' });
      const greeting = expectFinding(findings, {
        ruleId: 'at/part-language-mismatch',
        selector: '#greeting',
      });
      expect(greeting.tier).toBe('needs-review');
      expect(greeting.evidence.data?.['detected']).toBe('fr');
      const image = expectFinding(findings, {
        ruleId: 'at/part-language-mismatch',
        selector: '#map-img',
      });
      expect(image.evidence.data).toMatchObject({ declared: 'nl', detected: 'en' });
      const gallery = expectFinding(findings, {
        ruleId: 'at/part-language-mismatch',
        selector: '#gallery',
      });
      expect(gallery.evidence.data).toMatchObject({ declared: 'de', detected: 'en' });
      for (const f of findings.filter((x) => x.ruleId.endsWith('language-mismatch')))
        expect(f.tier).not.toBe('violation');
      expect(findings.filter((x) => x.ruleId === 'at/page-language-mismatch')).toEqual([]);
      expect(await scan('at/part-language-mismatch-ok.html')).toEqual([]);
    });

    it.each([
      ['cyrillic', 'Cyrl'],
      ['arabic', 'Arab'],
      ['han', 'Hani'],
      ['ethiopic', 'Ethi'],
    ])(
      'finds an English lang on a page in the %s script, and not on its correct pattern',
      async (name, script) => {
        const findings = await scan(`at/page-language-script-${name}.html`);
        const f = expectFinding(findings, {
          ruleId: 'at/page-language-mismatch',
          selector: 'html',
        });
        expect(f.tier).toBe('likely');
        expect(f.evidence.data).toMatchObject({
          basis: 'script',
          declared: 'en',
          foundScript: script,
        });
        expect(await scan(`at/page-language-script-${name}-ok.html`)).toEqual([]);
      },
    );

    it('asks about a short page in another script', async () => {
      const findings = await scan('at/page-language-script-short.html');
      const f = expectFinding(findings, { ruleId: 'at/page-language-mismatch', selector: 'html' });
      expect(f.tier).toBe('needs-review');
      expect(f.evidence.data).toMatchObject({ basis: 'script', foundScript: 'Thai', letters: 8 });
      expect(await scan('at/page-language-script-short-ok.html')).toEqual([]);
    });

    it('asks when the page metadata names another language and the text is too short', async () => {
      const findings = await scan('at/page-language-claims.html');
      const f = expectFinding(findings, { ruleId: 'at/page-language-mismatch', selector: 'html' });
      expect(f.tier).toBe('needs-review');
      expect(f.evidence.data).toMatchObject({ basis: 'claims', declared: 'en', claimed: 'fr' });
      const sources = (f.evidence.data?.['claims'] as Array<{ source: string }>).map(
        (c) => c.source,
      );
      expect(sources).toEqual(expect.arrayContaining(['content-language', 'og:locale']));
      expect(await scan('at/page-language-claims-ok.html')).toEqual([]);
    });

    it('presses a language switcher that rewrites the page and leaves lang alone', async () => {
      const findings = await scan('at/page-language-switcher.html');
      const f = expectFinding(findings, {
        ruleId: 'at/page-language-mismatch',
        selector: '#switch-fr',
      });
      expect(f.tier).toBe('likely');
      expect(f.evidence.data).toMatchObject({
        basis: 'detector',
        trigger: 'language-switcher',
        target: 'fr',
        declared: 'en',
        detected: 'fr',
      });
      expect(findings.filter((x) => x.ruleId === 'at/page-language-mismatch')).toHaveLength(1);
      expect(await scan('at/page-language-switcher-ok.html')).toEqual([]);
    });

    it('does not press a language switcher when button probes are off', async () => {
      const findings = await scan('at/page-language-switcher.html', {
        config: { at: { probeButtons: 0 } },
      });
      expect(findings.filter((x) => x.ruleId === 'at/page-language-mismatch')).toEqual([]);
    });

    describe('pages the language check could not judge (#209)', () => {
      const gaps = async (html: string) => {
        const fx = await harness.open('blank.html');
        await fx.page.setContent(html);
        const seen: string[] = [];
        const findings = await createAtEngine().run({
          ...fx.ctx,
          reportIncomplete: (reason, options) => seen.push(`${reason} ${options?.ruleId ?? ''}`),
        });
        return { findings, seen };
      };

      it('lists a page with too little text as not checked, with no finding', async () => {
        const { findings, seen } = await gaps(
          '<!doctype html><html lang="en"><head><title>Sign in</title></head><body><main><h1>Sign in</h1></main></body></html>',
        );
        expect(seen).toContain('incomplete at/page-language-mismatch');
        expect(findings.filter((x) => x.ruleId === 'at/page-language-mismatch')).toEqual([]);
      });

      it('lists a page in a language the detector does not know as not checked', async () => {
        const { findings, seen } = await gaps(
          '<!doctype html><html lang="cy"><head><title>Llyfrgell</title></head><body><main><h1>Llyfrgell y dref</h1><p>Mae’r llyfrgell ar agor bob dydd o’r wythnos o naw tan chwech gyda’r nos.</p></main></body></html>',
        );
        expect(seen).toContain('incomplete at/page-language-mismatch');
        expect(findings.filter((x) => x.ruleId === 'at/page-language-mismatch')).toEqual([]);
      });

      it('lists nothing for a page it could judge', async () => {
        const { seen } = await gaps(
          '<!doctype html><html lang="en"><head><title>Library</title></head><body><main><h1>Town library</h1><p>The library is open every weekday from nine until six in the evening.</p></main></body></html>',
        );
        expect(seen.filter((s) => s.endsWith('at/page-language-mismatch'))).toEqual([]);
      });
    });
  });

  it('honors probe limits from config', async () => {
    const findings = await scan('at/status-message.html', {
      config: { at: { probeButtons: 0, probeForms: 0 } },
    });
    expect(findings).toEqual([]);
  });

  // One test per page: a single sweep over every fixture page outgrew any sensible timeout, and a
  // failure now names the page.
  describe('headings and labels (2.4.6, #202)', () => {
    const labels = async (page: string) =>
      (await scan(page))
        .filter((f) => f.ruleId.startsWith('at/label-'))
        .map((f) => `${f.ruleId} ${f.target.selector} ${f.tier}`)
        .sort();

    it('asks about fields that share a label with nothing to tell them apart', async () => {
      expect(await labels('at/label-duplicate.html')).toEqual([
        'at/label-duplicate #password needs-review',
        'at/label-duplicate #ship-name needs-review',
        'at/label-duplicate #ship-street needs-review',
      ]);
      const name = expectFinding(await scan('at/label-duplicate.html'), {
        ruleId: 'at/label-duplicate',
        selector: '#ship-name',
      });
      expect(name.evidence.data).toMatchObject({ fields: ['#ship-name', '#bill-name'] });
      // The headings moved off screen already say which is which: the fix quotes them.
      expect(name.fix).toContain('"Shipping address", "Billing address"');
      expect(await labels('at/label-duplicate-ok.html')).toEqual([]);
    });

    it('finds labels that are only a symbol or a number', async () => {
      expect(await labels('at/label-no-text.html')).toEqual([
        'at/label-no-text #answer-1 likely',
        'at/label-no-text #answer-2 likely',
        'at/label-no-text #email-field likely',
      ]);
      expect(await labels('at/label-no-text-ok.html')).toEqual([]);
    });

    it("asks about short labels that say nothing of what the field's code says", async () => {
      expect(await labels('at/label-purpose-mismatch.html')).toEqual([
        'at/label-purpose-mismatch #dob needs-review',
        'at/label-purpose-mismatch #fname needs-review',
        'at/label-purpose-mismatch #phone needs-review',
      ]);
      expect(await labels('at/label-purpose-mismatch-ok.html')).toEqual([]);
    });

    it('asks one outline question for repeated and numbered headings', async () => {
      const outline = async (page: string) =>
        (await scan(page))
          .filter((f) => f.ruleId === 'at/heading-outline')
          .map((f) => `${f.target.selector} ${f.tier} [${f.wcag.join(',')}]`);
      expect(await outline('at/heading-outline-duplicate.html')).toEqual([
        '#details-2 needs-review [2.4.6]',
      ]);
      expect(await outline('at/heading-outline-duplicate-ok.html')).toEqual([]);
      const [numbered] = (await scan('wcag/2-4-6-headings-labels.html')).filter(
        (f) => f.ruleId === 'at/heading-outline',
      );
      expect(numbered?.target.selector).toBe('#heading-1');
      expect(numbered?.fix).toContain('Orders usually arrive in 3 to 5 working days.');
    });
  });

  describe('toggle states and names that follow the control (4.1.2, #189)', () => {
    it('finds a switch, a mixed checkbox and a toggle button whose state never changes', async () => {
      const findings = await scan('at/toggle-state-not-updated.html');
      for (const selector of ['#orders-switch', '#topics-box', '#digest-button']) {
        const f = expectFinding(findings, { ruleId: 'at/toggle-state-not-updated', selector });
        expect(f.tier).toBe('violation');
        expect(f.wcag).toEqual(['4.1.2']);
      }
      expect(await scan('at/toggle-state-not-updated-ok.html')).toEqual([]);
    });

    it('finds a button whose look toggles with no pressed state', async () => {
      const f = expectFinding(await scan('at/toggle-state-missing.html'), {
        ruleId: 'at/toggle-state-missing',
        selector: '#favourite',
      });
      expect(f.tier).toBe('likely');
      expect(await scan('at/toggle-state-missing-ok.html')).toEqual([]);
    });

    it('finds a play button whose name stays "Play" while it shows pause (F20)', async () => {
      const findings = await scan('at/name-not-updated.html');
      const f = expectFinding(findings, {
        ruleId: 'at/name-not-updated',
        selector: '#play-button',
      });
      expect(f.evidence.data?.['kind']).toBe('icon');
      // One finding for the button: the stale name, not also a missing pressed state.
      expectNoFinding(findings, { ruleId: 'at/toggle-state-missing' });
      expect(await scan('at/name-not-updated-ok.html')).toEqual([]);
    });
  });

  describe('reports nothing on any correct-pattern page and no stray violations elsewhere', () => {
    const pages = expectedPages();

    it('covers the fixture site', () => {
      expect(pages.length).toBeGreaterThan(20);
    });

    it.each(pages.map((p): [string, boolean] => [p.page, p.correctPattern]))(
      '%s',
      async (page, correctPattern) => {
        const findings = await scan(page);
        const flagged = correctPattern ? findings : findings.filter((f) => f.tier === 'violation');
        const expected = correctPattern
          ? []
          : (JSON.parse(readFileSync(join(expectedDir, page.replace(/\.html$/, '.json')), 'utf-8'))
              .issues as Array<{ selector: string; wcag: string[] }>);
        const problems = flagged
          .filter(
            (f) =>
              !expected.some(
                (i) =>
                  i.wcag.some((sc) => f.wcag.includes(sc)) &&
                  i.selector.split(' | ').some((s) => s === f.target.selector || s === '*'),
              ),
          )
          .map((f) => `${f.ruleId} [${f.tier}] on ${f.target.selector}`);
        // Name the findings in the message: vitest folds an array diff to `Array(n)`.
        expect(
          problems,
          `${page} (expected findings in ${relative(process.cwd(), expectedDir)}): unexpected ${problems.join('; ')}`,
        ).toEqual([]);
      },
      120_000,
    );
  });
});
