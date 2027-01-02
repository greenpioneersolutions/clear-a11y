import { ensureFrameHelpers, ensureHelpers, type PassInput } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import { expectFinding, expectNoFinding, fixtureHarness } from '@clear-a11y/test-utils';
import { createVisualEngine } from '../src/index.js';
import { installComposedTree } from '../src/lib/composed.js';

const harness = fixtureHarness();

/** Every check except motion, to time the 2.2.2 tests on their own. */
const OTHER_CHECKS = [
  'reflow',
  'textResize',
  'textSpacing',
  'contrast',
  'nonTextContrast',
  'linkColor',
  'targetSize',
  'hover',
  'orientation',
  'animatedImages',
];
afterAll(() => harness.close());

const scan = async (path: string, config?: Record<string, unknown>): Promise<Finding[]> => {
  const fx = await harness.open(path, config ? { config: { visual: config } } : {});
  const findings = await createVisualEngine().run(fx.ctx);
  await fx.close();
  return findings;
};

/** Correct-pattern pages: the engine must report nothing at all, in any tier. */
const OK_PAGES = [
  'blank.html',
  'visual/ok.html',
  'visual/reflow-horizontal-scroll-ok.html',
  'visual/reflow-two-dimensional-ok.html',
  // #197: clipping, lost content, fixed content cut off and pinned bars at 320 CSS px; a wide
  // strip in a shadow root; a scrolling carousel whose buttons work.
  'visual/reflow-clipped-ok.html',
  'visual/reflow-content-lost-ok.html',
  'visual/reflow-fixed-cut-off-ok.html',
  'visual/reflow-sticky-bars-ok.html',
  'visual/reflow-horizontal-scroll-shadow-ok.html',
  'visual/reflow-two-dimensional-carousel-ok.html',
  // #197: a fixed notice that scrolls inside a short screen, a page in vertical lines that wraps
  // at 256 px, and a block of vertical text that scrolls in its own region.
  'visual/reflow-fixed-too-tall-ok.html',
  'visual/reflow-vertical-text-ok.html',
  'visual/reflow-vertical-text-block-ok.html',
  'visual/text-resize-clipped-ok.html',
  // #198: a narrow-screen style and a 512 px zoom layout, text sizes and form control text.
  'visual/text-resize-clipped-breakpoint-ok.html',
  'visual/text-resize-clipped-narrow-ok.html',
  'visual/text-not-resizable-ok.html',
  // #198: small print in rem on a page that doesn't read devicePixelRatio, zoomed for real.
  'visual/text-shrinks-on-zoom-ok.html',
  'visual/control-text-not-resized-ok.html',
  // A heading in rem on a page in px, with a button that inherits the body's px size: the button
  // follows the text around it, and one heading doesn't make the page's text grow.
  'static/aria-tooltip-name-ok.html',
  // #198: a shortened summary with a link to the full text, a menu behind a button at 200% zoom,
  // and a map that zooms itself only under the pointer.
  'visual/text-resize-truncated-answered-ok.html',
  'visual/resize-content-lost-ok.html',
  'visual/zoom-shortcut-blocked-ok.html',
  'visual/text-spacing-clipped-ok.html',
  // #212: inline !important spacing that meets the minimums, and a component in a shadow root
  // whose note grows with the spacing.
  'visual/text-spacing-inline-important-ok.html',
  'visual/text-spacing-clipped-shadow-ok.html',
  // #212 lost function: a card body with a minimum height, and a note in the flow above its link.
  'visual/text-spacing-control-lost-ok.html',
  // #212 item 5: div paragraphs in a card that grows, short one-line divs in a fixed box, wrapped
  // list items, and a label drawn by ::before in a box with a minimum height.
  'visual/text-spacing-wider-ok.html',
  // #212 item 5 follow-up: a label drawn by ::before in a row that wraps, and one in a web
  // component's box with a minimum height.
  'visual/text-spacing-generated-overlap-ok.html',
  // #212 item 6: a one-line name with an ellipsis whose box leaves room for the spacing, and a
  // card script that shortens the summary only past six lines at the line height in use.
  'visual/text-spacing-truncated-ok.html',
  'visual/text-spacing-starts-clipping-ok.html',
  'visual/text-overlap-ok.html',
  // #198: px fonts with line heights as tight as the text (W3C BAD's tickets page): with font
  // sizes forced to double, the line heights double too, and touching line boxes aren't overlap.
  'visual/text-overlap-line-height-ok.html',
  'visual/contrast-over-background-ok.html',
  // #188: text in a modern color syntax, in an open shadow root and in a same-origin frame.
  'visual/contrast-modern-color-ok.html',
  'visual/contrast-in-shadow-root-ok.html',
  'visual/contrast-in-frame-ok.html',
  // #188: symbols measured against 1.4.11's 3:1, including stars at 3.4:1.
  'visual/symbol-contrast-ok.html',
  // #188: readable placeholders (three fields that share one style), readable ::before/::after
  // text, counters and a required star (not words), and dark gradient text.
  'visual/placeholder-contrast-ok.html',
  'visual/generated-text-contrast-ok.html',
  // #188: numbered badges drawn by ::before on their own color over a pale photo (the desktop
  // focus view and the review overlay): the badge edges over the photo are not glyphs.
  'visual/generated-text-badge-ok.html',
  'visual/contrast-gradient-text-ok.html',
  // #188 lead 3: white text on a scrim over a drifting gradient, passing in every frame.
  'visual/contrast-moving-background-ok.html',
  // #188 item 3: hover and focus styles that stay readable (darker, or inverted to white on
  // dark), one that only changes a border or an underline, and a disabled button's pale hover.
  'visual/hover-focus-text-contrast-ok.html',
  // #188 follow-up: twenty link styles, more than the old cap of ten; five change their colors
  // on hover or focus, all readable.
  'visual/hover-focus-text-contrast-styles-ok.html',
  // #188: sixteen link styles sharing one hover and one focus look, measured once each.
  'visual/hover-focus-text-contrast-shared-ok.html',
  'visual/non-text-contrast-ok.html',
  // Found by dogfooding the report's search dialog: a field in an open modal dialog on a scrolled
  // page was measured on a capture of the whole page, where the dialog is not.
  'visual/non-text-contrast-dialog-ok.html',
  // #103: a text area taller than the screen, in that kind of dialog, was still captured from the
  // whole page.
  'visual/non-text-contrast-tall-ok.html',
  // #194: custom checkboxes, radio buttons, switches and sliders, a field in a shadow root, a
  // browser-default field (exempt), a borderless field under its label, and a clear checked state.
  'visual/non-text-contrast-checkbox-ok.html',
  'visual/non-text-contrast-radio-ok.html',
  'visual/non-text-contrast-switch-ok.html',
  'visual/non-text-contrast-slider-ok.html',
  'visual/non-text-contrast-shadow-ok.html',
  'visual/non-text-contrast-default-ok.html',
  'visual/non-text-contrast-label-above-ok.html',
  // #194: field boundaries drawn with a box-shadow ring instead of a border.
  'visual/non-text-contrast-ring-ok.html',
  // #194 item 4: a strong status icon and chart, a light icon on a dark card, and a pale logo,
  // decorative wave and empty-alt icon that are not measured.
  'visual/graphic-contrast-ok.html',
  // #562: a dark data line over pale gridlines, in SVG and on a canvas, and a clear icon link.
  'visual/graphic-contrast-parts-ok.html',
  'visual/state-change-contrast-ok.html',
  // #194 item 2b: a selected tab with a clear underline and switches with a clear thumb.
  'visual/state-indicator-contrast-ok.html',
  // A current link dimmed behind an open modal's backdrop: inert, so not measured.
  'visual/state-indicator-contrast-modal-ok.html',
  'visual/target-size-ok.html',
  'visual/target-size-inline-link-ok.html',
  // #207: a ::after hit area, checkboxes inside tall labels, equivalent links to the same
  // addresses and browser-default checkboxes.
  'visual/target-size-hit-area-ok.html',
  'visual/target-size-label-ok.html',
  'visual/target-size-equivalent-ok.html',
  'visual/target-size-user-agent-ok.html',
  // #207 lead 1: a delegated listener on a row of real buttons, and buttons in a web component.
  'visual/target-size-click-listeners-ok.html',
  // #562: 28px toolbar buttons in a same-origin frame, and 28px buttons inside the children of a
  // list whose one click listener acts on them.
  'visual/target-size-in-frame-ok.html',
  'visual/target-size-delegated-ok.html',
  // #207 lead 4: the seeded chips with the size token at 24px, and 24px corner buttons 8px apart.
  'visual/target-size-chips-ok.html',
  'visual/target-size-card-corner-ok.html',
  'visual/hover-content-not-dismissible-ok.html',
  'visual/hover-content-not-hoverable-ok.html',
  'visual/hover-content-not-persistent-ok.html',
  // #211: a script-only tooltip, 21 help icons, Escape after focus, a status that updates
  // itself, Bootstrap- and Popper-style tooltips, a CSS fly-out menu, and content 1.4.13 exempts.
  'visual/hover-content-script-tooltip-ok.html',
  'visual/hover-content-many-icons-ok.html',
  'visual/hover-content-escape-focus-ok.html',
  'visual/hover-content-timer-ok.html',
  'visual/hover-content-bootstrap-tooltip-ok.html',
  'visual/hover-content-popover-ok.html',
  'visual/hover-content-flyout-nav-ok.html',
  'visual/hover-content-exempt-ok.html',
  // #211 lead 1: tooltips inside web components (`:host(:hover)` rules in an adopted style sheet,
  // and a script tooltip in an open shadow root) that close on Escape and can be hovered.
  'visual/hover-content-shadow-tooltip-ok.html',
  // #211 lead 2: a tooltip that ends at its row's edge and wraps to fit at 200% zoom and 320 px.
  'visual/hover-content-off-screen-ok.html',
  // Found by scanning the docs site (S15): inline links wrapping across lines were compared by
  // their bounding boxes, and a hover-revealed heading anchor "covered" only the heading's padding.
  'visual/wrapped-links-ok.html',
  'visual/heading-anchor-hover-ok.html',
  // Found by dogfooding the desktop app (S14): text inside a closed <details> was measured.
  'visual/details-closed-ok.html',
  'visual/motion-without-pause-ok.html',
  // W3C ACT efbfc7: an <input type="button"> in the page header pauses updates in the main.
  'visual/motion-without-pause-page-control-ok.html',
  // W3C ACT efbfc7 examples 4 and 5: a select sets how often the rate updates, and a settings
  // disclosure holds the pause button.
  'visual/motion-without-pause-frequency-ok.html',
  'visual/motion-without-pause-settings-ok.html',
  'visual/orientation-locked-ok.html',
  'visual/animated-image-without-pause-ok.html',
  // #176: a slow pulse and a soft large shimmer, both stopping within five seconds.
  'visual/flash-threshold-ok.html',
  'visual/link-color-only-ok.html',
  'wcag/1-4-1-use-of-color-ok.html',
  'keyboard/ok.html',
  'static/ok.html',
];

describe('engine-visual (integration)', () => {
  it.each(OK_PAGES)('reports nothing on %s', async (page) => {
    expectNoFinding(await scan(page));
  });

  describe('reflow (1.4.10)', () => {
    it('finds the fixed-width layout box and restores the viewport', async () => {
      const fx = await harness.open('visual/reflow-horizontal-scroll.html');
      const findings = await createVisualEngine().run(fx.ctx);
      const f = expectFinding(findings, {
        ruleId: 'visual/reflow-horizontal-scroll',
        selector: '#layout',
      });
      expect(f.tier).toBe('violation');
      expect(f.evidence.data).toMatchObject({ viewportWidth: 320, documentScrollWidth: 976 });
      expect(f.evidence.screenshot).toMatch(/^memory:/);
      // #197: the fix names the declaration that fixes the width, with where it is set.
      expect(f.evidence.data).toMatchObject({ causeKind: 'fixed-width', computedWidth: '960px' });
      expect(f.fix).toContain('Replace `width: 960px` with `max-width: 960px`');
      expect(f.fix).toContain("the page's <style>");
      expect(fx.page.viewportSize()).toEqual({ width: 1280, height: 800 });
      await fx.close();
    });

    it('finds the 1100px content column on the S00 reflow page', async () => {
      expectFinding(await scan('visual/reflow.html'), {
        ruleId: 'visual/reflow-horizontal-scroll',
        selector: '#content',
      });
    });

    it('asks about a sideways-scrolling region that is not a table', async () => {
      const f = expectFinding(await scan('visual/reflow-two-dimensional.html'), {
        ruleId: 'visual/reflow-two-dimensional',
        selector: '#plans',
      });
      expect(f.tier).toBe('needs-review');
      expect(f.question).toMatch(/two-dimensional/);
    });

    it('finds the text box cut off at 320 CSS px that showed in full at the wide render', async () => {
      const f = expectFinding(await scan('visual/reflow-clipped.html'), {
        ruleId: 'visual/reflow-clipped',
        selector: '#returns-policy',
      });
      expect(f.tier).toBe('violation');
      expect(f.wcag).toEqual(['1.4.10']);
      // #197: the height set only in the narrow-screen media query is named, read at 320 px.
      expect(f.message).toContain('`height: 4.5em`');
      expect(f.fix).toContain('`min-height: 4.5em`');
    });

    it('cites 1.4.10 on the 1.4.4 finding when the same box is cut off at 320 CSS px', async () => {
      const findings = await scan('visual/text-resize-clipped-card.html');
      const f = expectFinding(findings, {
        ruleId: 'visual/text-resize-clipped',
        selector: '#plan-description',
      });
      expect(f.wcag).toEqual(['1.4.4', '1.4.10']);
      expect(findings.filter((x) => x.ruleId === 'visual/reflow-clipped')).toHaveLength(0);
    });

    it('finds navigation that is gone at 320 CSS px with no menu to reach it', async () => {
      const f = expectFinding(await scan('visual/reflow-content-lost.html'), {
        ruleId: 'visual/reflow-content-lost',
        selector: '#site-nav',
      });
      expect(f.tier).toBe('likely');
    });

    it('asks about navigation the menu button does not bring back', async () => {
      const f = expectFinding(await scan('visual/reflow-content-lost-menu.html'), {
        ruleId: 'visual/reflow-content-lost',
        selector: '#main-nav',
      });
      expect(f.tier).toBe('needs-review');
      expect(f.question).toBeTruthy();
    });

    it('finds the fixed banner whose buttons are cut off at 320 CSS px', async () => {
      const f = expectFinding(await scan('visual/reflow-fixed-cut-off.html'), {
        ruleId: 'visual/reflow-fixed-cut-off',
        selector: '#cookie-banner',
      });
      expect(f.tier).toBe('violation');
    });

    it('asks about pinned bars that cover most of a 320 x 256 screen', async () => {
      const findings = await scan('visual/reflow-sticky-bars.html');
      const f = findings.find((x) => x.ruleId === 'visual/reflow-sticky-bars');
      expect(f?.tier).toBe('needs-review');
      expect(f?.question).toBeTruthy();
    });

    it('finds a wide strip inside a shadow root', async () => {
      const findings = await scan('visual/reflow-horizontal-scroll-shadow.html');
      const f = findings.find((x) => x.ruleId === 'visual/reflow-horizontal-scroll');
      expect(f?.target.selector).toContain('#wide-strip');
    });

    it('finds the fixed notice whose heading runs off the top of a 256 px tall screen', async () => {
      const f = expectFinding(await scan('visual/reflow-fixed-too-tall.html'), {
        ruleId: 'visual/reflow-fixed-too-tall',
        selector: '#cookie-notice',
      });
      expect(f.tier).toBe('violation');
      expect(f.evidence.data?.['cutOff']).toEqual(
        expect.arrayContaining([expect.objectContaining({ selector: '#cookie-title' })]),
      );
    });

    it('finds a page in vertical lines that scrolls down at 256 px tall', async () => {
      const findings = await scan('visual/reflow-vertical-text.html');
      const f = expectFinding(findings, {
        ruleId: 'visual/reflow-vertical-text',
        selector: '#ward-notice',
      });
      expect(f.tier).toBe('violation');
      expect(f.evidence.data).toMatchObject({ writingMode: 'vertical', viewportHeight: 256 });
      // Sideways scrolling is the reading direction of a vertical page.
      expectNoFinding(findings, { ruleId: 'visual/reflow-horizontal-scroll' });
      // The masthead pinned to the right edge covers more than half of the width.
      const bars = findings.find((x) => x.ruleId === 'visual/reflow-sticky-bars');
      expect(bars?.target.selector).toBe('#masthead');
      expect(bars?.tier).toBe('needs-review');
    });

    it('asks about a block of vertical text that widens a horizontal page', async () => {
      const findings = await scan('visual/reflow-vertical-text-block.html');
      const f = expectFinding(findings, {
        ruleId: 'visual/reflow-vertical-text',
        selector: '#haiku',
      });
      expect(f.tier).toBe('needs-review');
      expect(f.question).toMatch(/\?$/);
      expectNoFinding(findings, { ruleId: 'visual/reflow-horizontal-scroll' });
    });

    it('asks about a small table-like row that scrolls sideways', async () => {
      const f = expectFinding(await scan('visual/reflow-two-dimensional-small-table.html'), {
        ruleId: 'visual/reflow-two-dimensional',
        selector: '#plan-row',
      });
      expect(f.tier).toBe('needs-review');
    });
  });

  describe('text resize (1.4.4)', () => {
    it('asks about the button label truncated with an ellipsis at the 200% zoom layout', async () => {
      // A single nowrap line ending in an ellipsis is a clean truncation (W3C ACT rule 59br37
      // passes it): it loses content only if the full text isn't available another way.
      const f = expectFinding(await scan('visual/text-resize-clipped.html'), {
        ruleId: 'visual/text-resize-clipped',
        selector: '#subscribe-button',
      });
      expect(f.tier).toBe('needs-review');
      expect(f.question).toMatch(/another way/);
      expect(f.evidence.data).toMatchObject({ mode: 'zoom' });
    });

    it('finds the card description cut off mid-text at the 200% zoom layout', async () => {
      const f = expectFinding(await scan('visual/text-resize-clipped-card.html'), {
        ruleId: 'visual/text-resize-clipped',
        selector: '#plan-description',
      });
      expect(f.tier).toBe('violation');
      expect(f.evidence.data).toMatchObject({ mode: 'zoom' });
    });

    it('names the CSS that clips the card and adds a crop from before the zoom', async () => {
      const f = expectFinding(await scan('visual/text-resize-clipped-card.html'), {
        ruleId: 'visual/text-resize-clipped',
        selector: '#plan-description',
      });
      expect(f.evidence.data?.['cause']).toEqual(
        expect.arrayContaining([expect.objectContaining({ property: 'height', value: '4.5em' })]),
      );
      expect(f.fix).toContain('`min-height: 4.5em`');
      expect(f.message).toContain('`height: 4.5em`');
      expect(f.evidence.screenshot).toMatch(/^memory:/);
      expect(f.evidence.data?.['beforeScreenshot']).toMatch(/^memory:/);
    });

    it('records a pass instead of asking when a link right after the box leads to the full text', async () => {
      const fx = await harness.open('visual/text-resize-truncated-answered-ok.html');
      const passes: PassInput[] = [];
      fx.ctx.recordPass = (p) => passes.push(p);
      const findings = await createVisualEngine().run(fx.ctx);
      await fx.close();
      expectNoFinding(findings, { ruleId: 'visual/text-resize-clipped' });
      const pass = passes.find(
        (p) => p.ruleId === 'visual/text-resize-clipped' && p.selector === '#forms-summary',
      );
      expect(pass?.evidence?.data).toMatchObject({
        truncated: true,
        answer: { kind: 'link', text: 'Full description of the forms course' },
      });
    });

    it('finds a box that only clips in the zoomed layout (a narrow-screen style)', async () => {
      // ACT 59br37 Failed Example 3: the fixed height and overflow: hidden come from a media
      // query, so the note doesn't clip at all at full size.
      const f = expectFinding(await scan('visual/text-resize-clipped-breakpoint.html'), {
        ruleId: 'visual/text-resize-clipped',
        selector: '#delivery-note',
      });
      expect(f.tier).toBe('violation');
      expect(f.evidence.data).toMatchObject({ mode: 'zoom', before: 'not clipping' });
    });

    it('finds a box that holds its text at 640 px but cuts it off at 512 px', async () => {
      const f = expectFinding(await scan('visual/text-resize-clipped-narrow.html'), {
        ruleId: 'visual/text-resize-clipped',
        selector: '#services',
      });
      expect(f.tier).toBe('violation');
      expect(f.evidence.data).toMatchObject({
        mode: 'zoom',
        layout: '512x320',
        window: '1024x640',
      });
    });

    it('finds text sized in viewport units that does not grow when zoomed (F94)', async () => {
      const f = expectFinding(await scan('visual/text-not-resizable.html'), {
        ruleId: 'visual/text-not-resizable',
        selector: '#sale-banner',
      });
      expect(f.tier).toBe('violation');
      expect(f.evidence.data).toMatchObject({ fontSize: 25.6, viewport: '1280x800' });
    });

    it('finds small print that a script shrinks as browser zoom raises devicePixelRatio (#198)', async () => {
      // The zoom layouts double the device pixel ratio, as real zoom does, so the script halves
      // the text in CSS px there; in px, it ignores the text size setting too.
      const f = expectFinding(await scan('visual/text-shrinks-on-zoom.html'), {
        ruleId: 'visual/text-not-resizable',
        selector: '#small-print',
      });
      expect(f.evidence.data).toMatchObject({ fontSize: 14, viewport: '1280x800' });
      expect(f.evidence.data?.['measured']).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ method: 'zoom', layout: '640x400', fontSize: 7 }),
        ]),
      );
      expect(f.message).toMatch(/devicePixelRatio/);
    });

    it('finds the form field whose text keeps its size when the text size is doubled (F80)', async () => {
      const f = expectFinding(await scan('visual/control-text-not-resized.html'), {
        ruleId: 'visual/control-text-not-resized',
        selector: '#contact-email',
      });
      expect(f.tier).toBe('likely');
      expect(f.evidence.data).toMatchObject({ fontSizeBefore: 16, fontSizeAfter: 16 });
    });

    it('finds the heading that overlaps the paragraph when text is enlarged', async () => {
      const f = expectFinding(await scan('visual/text-overlap.html'), {
        ruleId: 'visual/text-overlap',
        selector: '#promo-heading',
      });
      expect(f.tier).toBe('likely');
      expect(f.wcag).toEqual(['1.4.4']);
      // All of its text is in px, so the browser's text size setting leaves it alone: the
      // engine forces the font sizes instead, and shows the heading before and after.
      expect(f.evidence.data).toMatchObject({ change: 'text-only', method: 'font-sizes-forced' });
      expect(f.evidence.screenshot).toMatch(/^memory:/);
      expect(f.evidence.data?.['beforeScreenshot']).toMatch(/^memory:/);
    });

    it('asks about links that disappear at 200% zoom with nothing in their place', async () => {
      const f = expectFinding(await scan('visual/resize-content-lost.html'), {
        ruleId: 'visual/resize-content-lost',
        selector: '#account-nav',
      });
      expect(f.tier).toBe('needs-review');
      expect(f.wcag).toEqual(['1.4.4']);
      expect(f.question).toMatch(/"Orders"/);
      expect(f.evidence.data).toMatchObject({ layout: '640x400', window: '1280x800' });
    });

    it('asks about a page that cancels the zoom-in shortcuts', async () => {
      const f = expectFinding(await scan('visual/zoom-shortcut-blocked.html'), {
        ruleId: 'visual/zoom-shortcut-blocked',
        selector: 'html',
      });
      expect(f.tier).toBe('needs-review');
      expect(f.question?.endsWith('?')).toBe(true);
      expect(f.evidence.data?.['blocked']).toEqual(
        expect.arrayContaining(['Ctrl+=', 'Cmd+=', 'Ctrl+wheel']),
      );
    });

    it('does not count an open listbox drawn over the list under it as an overlap (#188)', async () => {
      // The states engine scans this page with the region popup open; at 200% text the options
      // sit over other stores than before, which is not text running into text.
      const fx = await harness.open('states/context-change-on-input-custom-ok.html', {
        config: {
          visual: {
            ...Object.fromEntries(OTHER_CHECKS.map((c) => [c, false])),
            motion: false,
            textResize: true,
            reflow: true,
          },
        },
      });
      await fx.page.click('#region');
      expect(await fx.page.getAttribute('#region', 'aria-expanded')).toBe('true');
      const findings = await createVisualEngine().run(fx.ctx);
      await fx.close();
      expectNoFinding(findings, { ruleId: 'visual/text-overlap' });
    });
  });

  describe('text spacing (1.4.12)', () => {
    it('finds the note clipped by the WCAG spacing overrides', async () => {
      const f = expectFinding(await scan('visual/text-spacing-clipped.html'), {
        ruleId: 'visual/text-spacing-clipped',
        selector: '#shipping-note',
      });
      expect(f.tier).toBe('violation');
    });

    it('finds the clipped card text on the S00 text-spacing page', async () => {
      expectFinding(await scan('visual/text-spacing.html'), {
        ruleId: 'visual/text-spacing-clipped',
        selector: '#card-text',
      });
    });

    it('names the CSS that clips and suggests min-height (C36)', async () => {
      const f = expectFinding(await scan('visual/text-spacing-clipped.html'), {
        ruleId: 'visual/text-spacing-clipped',
        selector: '#shipping-note',
      });
      expect(f.fix).toContain('`min-height: 1.2em`');
      expect(f.message).toContain('`height: 1.2em`');
      expect(f.evidence.data?.['cause']).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            property: 'height',
            value: '1.2em',
            selector: '#shipping-note',
          }),
        ]),
      );
    });

    it('reports spacing locked by inline !important, likely (ACT 24afc2, 9e45ec, 78fd32)', async () => {
      const findings = await scan('visual/text-spacing-inline-important.html');
      for (const selector of ['#opening-hours', '#returns-note', '#pickup-note']) {
        const f = expectFinding(findings, {
          ruleId: 'visual/text-spacing-inline-important',
          selector,
        });
        expect(f.tier).toBe('likely');
        expect(f.wcag).toEqual(['1.4.12']);
      }
      expect(
        findings.find((f) => f.target.selector === '#pickup-note')?.evidence.data?.['failures'],
      ).toEqual([expect.objectContaining({ property: 'line-height', usedPx: 20, requiredPx: 30 })]);
    });

    it('overrides an inline !important line height to find the clipped note', async () => {
      const f = expectFinding(await scan('visual/text-spacing-clipped-inline.html'), {
        ruleId: 'visual/text-spacing-clipped',
        selector: '#stock-note',
      });
      expect(f.tier).toBe('violation');
    });

    it('applies the spacing inside an open shadow root', async () => {
      const findings = await scan('visual/text-spacing-clipped-shadow.html');
      const f = findings.find(
        (x) =>
          x.ruleId === 'visual/text-spacing-clipped' &&
          x.target.selector.startsWith('#delivery-card >>> '),
      );
      expect(f?.tier).toBe('violation');
    });

    it('asks about an ellipsis that hides more of the line, as for 1.4.4', async () => {
      const f = expectFinding(await scan('visual/text-spacing-truncated.html'), {
        ruleId: 'visual/text-spacing-clipped',
        selector: '#item-name',
      });
      expect(f.tier).toBe('needs-review');
      expect(f.question).toMatch(/another way/);
    });

    it('finds a box that only starts clipping once the spacing is on (#212)', async () => {
      const f = expectFinding(await scan('visual/text-spacing-starts-clipping.html'), {
        ruleId: 'visual/text-spacing-clipped',
        selector: '#summary',
      });
      expect(f.tier).toBe('violation');
    });

    it('puts back every style attribute and shadow root style it changed', async () => {
      const fx = await harness.open('visual/text-spacing-clipped-inline.html');
      const before = await fx.page.evaluate(
        () => document.getElementById('stock-note')?.getAttribute('style') ?? null,
      );
      await createVisualEngine().run(fx.ctx);
      const after = await fx.page.evaluate(
        () => document.getElementById('stock-note')?.getAttribute('style') ?? null,
      );
      expect(after).toBe(before);
      await fx.close();

      const shadow = await harness.open('visual/text-spacing-clipped-shadow.html');
      await createVisualEngine().run(shadow.ctx);
      const sheets = await shadow.page.evaluate(
        () => document.getElementById('delivery-card')?.shadowRoot?.adoptedStyleSheets.length,
      );
      expect(sheets).toBe(0);
      await shadow.close();
    });

    it('reports a button pushed out of a box that hides its overflow (lost function, #212)', async () => {
      const f = expectFinding(await scan('visual/text-spacing-control-lost.html'), {
        ruleId: 'visual/text-spacing-control-lost',
        selector: '#add-to-cart',
      });
      expect(f.tier).toBe('violation');
      expect(f.wcag).toEqual(['1.4.12']);
      expect(f.message).toContain('#product-body, which hides its overflow');
      expect(f.evidence.data).toMatchObject({ how: 'clipped', pointsHit: 0 });
    });

    it('reports a link covered by a positioned note that grows with the spacing (#212)', async () => {
      const findings = await scan('visual/text-spacing-control-covered.html');
      const f = expectFinding(findings, {
        ruleId: 'visual/text-spacing-control-lost',
        selector: '#sale-link',
      });
      expect(f.tier).toBe('violation');
      expect(f.evidence.data).toMatchObject({ how: 'covered', coveredBy: '#sale-note' });
      // The note's text stays readable on top: no overlap finding for the link as well.
      expect(
        findings.filter(
          (x) =>
            x.ruleId === 'visual/text-spacing-clipped' &&
            x.evidence.data?.['overlap'] === '#sale-link',
        ),
      ).toEqual([]);
    });

    it('gives div paragraphs the paragraph spacing too, and reports the clip as likely (#212 item 5)', async () => {
      const f = expectFinding(await scan('visual/text-spacing-paragraph-blocks.html'), {
        ruleId: 'visual/text-spacing-clipped',
        selector: '#care-card',
      });
      expect(f.tier).toBe('likely');
      expect(f.evidence.data).toMatchObject({ coverage: 'paragraph-spacing' });
      expect(f.message).toContain('div or li blocks that work as paragraphs');
      // A crop from before any spacing, next to the crop with it (#562).
      expect(f.evidence.screenshot).toEqual(expect.any(String));
      expect(f.evidence.data?.['beforeScreenshot']).toEqual(expect.any(String));
    });

    it('finds div paragraphs that run into the note after their card, with a before crop (#562)', async () => {
      const findings = await scan('visual/text-spacing-paragraph-overlap.html');
      const f = findings.find(
        (x) =>
          x.ruleId === 'visual/text-spacing-clipped' &&
          ['#reproof-text', '#storage-note'].includes(x.target.selector),
      );
      expect(f?.tier).toBe('likely');
      expect(f?.evidence.data).toMatchObject({ coverage: 'paragraph-spacing' });
      expect(f?.evidence.data?.['overlap']).toMatch(/^#(reproof-text|storage-note)$/);
      expect(f?.evidence.screenshot).toEqual(expect.any(String));
      expect(f?.evidence.data?.['beforeScreenshot']).toEqual(expect.any(String));
    });

    it('measures a label drawn by ::before with its generated text on and off (#212 item 5)', async () => {
      const f = expectFinding(await scan('visual/text-spacing-generated-text.html'), {
        ruleId: 'visual/text-spacing-clipped',
        selector: '#stock-badge',
      });
      expect(f.tier).toBe('likely');
      expect(f.evidence.data).toMatchObject({ coverage: 'generated-text' });
      expect(f.message).toContain('::before or ::after');
    });

    it('finds a label drawn by ::before that runs into the text after it (#212 item 5)', async () => {
      const f = expectFinding(await scan('visual/text-spacing-generated-overlap.html'), {
        ruleId: 'visual/text-spacing-clipped',
        selector: '#stock-tag',
      });
      expect(f.tier).toBe('likely');
      expect(f.evidence.data).toMatchObject({ coverage: 'generated-text', overlap: '#shoe-name' });
      expect(f.evidence.data?.['beforeScreenshot']).toEqual(expect.any(String));
      expect(f.message).toContain('::before or ::after');
    });

    it('measures a label drawn by ::before inside an open shadow root (#212 item 5)', async () => {
      const f = expectFinding(await scan('visual/text-spacing-generated-shadow.html'), {
        ruleId: 'visual/text-spacing-clipped',
        selector: '#offer-card >>> #offer-badge',
      });
      expect(f.tier).toBe('likely');
      expect(f.evidence.data).toMatchObject({ coverage: 'generated-text' });
      expect(f.evidence.data?.['beforeScreenshot']).toEqual(expect.any(String));
    });

    it('puts back the paragraph blocks and generated text it changed', async () => {
      const fx = await harness.open('visual/text-spacing-paragraph-blocks.html');
      await createVisualEngine().run(fx.ctx);
      // What the wider passes change: an inline margin on the paragraph blocks, and the marker and
      // style element that turn generated text off. None of the page's elements had a style
      // attribute, and none has one afterwards, not even an empty one.
      const left = await fx.page.evaluate(() => ({
        styled: document.querySelectorAll('[style]').length,
        markers: document.querySelectorAll('[data-ca11y-generated-off]').length,
        offStyles: Array.from(document.querySelectorAll('style')).filter((s) =>
          (s.textContent ?? '').includes('data-ca11y-generated-off'),
        ).length,
      }));
      expect(left).toEqual({ styled: 0, markers: 0, offStyles: 0 });
      await fx.close();
    });

    it('takes the generated-text rule out of the shadow root again', async () => {
      const fx = await harness.open('visual/text-spacing-generated-shadow.html');
      await createVisualEngine().run(fx.ctx);
      const left = await fx.page.evaluate(() => {
        const root = document.getElementById('offer-card')?.shadowRoot;
        const off = (css: string) => css.includes('data-ca11y-generated-off');
        return {
          sheets: (root?.adoptedStyleSheets ?? []).filter((sheet) =>
            Array.from(sheet.cssRules).some((r) => off(r.cssText)),
          ).length,
          styles: Array.from(root?.querySelectorAll('style') ?? []).filter((st) =>
            off(st.textContent ?? ''),
          ).length,
          markers: root?.querySelectorAll('[data-ca11y-generated-off]').length,
        };
      });
      expect(left).toEqual({ sheets: 0, styles: 0, markers: 0 });
      await fx.close();
    });

    it('removes the spacing overrides afterwards', async () => {
      const fx = await harness.open('visual/text-spacing.html');
      await createVisualEngine().run(fx.ctx);
      const left = await fx.page.evaluate(() => ({
        style: !!document.getElementById('ca11y-visual-text-spacing'),
        fontSize: document.documentElement.style.fontSize,
      }));
      expect(left).toEqual({ style: false, fontSize: '' });
      await fx.close();
    });
  });

  describe('leaves the page as it found it', () => {
    // Every check that sets inline styles (text resize, text spacing, paragraph spacing, the hover
    // lift) puts each style attribute back exactly, and screenshots hide the caret without inline
    // styles: no attribute is added, changed or left empty (Chromium writes an inline style back to
    // the attribute lazily, which once left style="" on the root and every field).
    it.each([
      // The page #477 found empty style attributes on.
      'visual/text-spacing-clipped-ok.html',
      // Fields: the contrast shots hide their caret.
      'visual/placeholder-contrast-ok.html',
      // Style attributes with !important: given the spacing inline, then put back as written.
      'visual/text-spacing-inline-important.html',
      // Content on hover, lifted for a capture of what it covers.
      'visual/hover-content-not-persistent-ok.html',
      // ARIA states and classes set to a peer's for a shot, then put back (#194 item 2b).
      'visual/state-indicator-contrast.html',
      'visual/state-indicator-contrast-switch.html',
    ])('%s', async (path) => {
      const fx = await harness.open(path);
      const body = () => fx.page.evaluate(() => document.body.outerHTML);
      const before = await body();
      await createVisualEngine().run(fx.ctx);
      expect(await body()).toBe(before);
      await fx.close();
    });
  });

  describe('real-pixel contrast (1.4.3, 1.4.11)', () => {
    it('finds white text on a pale gradient that rules scanners can only flag for review', async () => {
      const f = expectFinding(await scan('visual/contrast-over-image.html'), {
        ruleId: 'visual/contrast-over-background',
        selector: '#hero-title',
      });
      expect(f.tier).toBe('violation');
      expect(f.evidence.data).toMatchObject({ method: 'real-pixel', threshold: 3 });
      expect(f.evidence.data?.['median']).toBeLessThan(1.5);
    });

    it('finds white text on a pale local photo', async () => {
      const f = expectFinding(await scan('visual/contrast-over-background.html'), {
        ruleId: 'visual/contrast-over-background',
        selector: '#banner-caption',
      });
      expect(f.evidence.data).toMatchObject({ threshold: 4.5 });
    });

    it('records verified passes for text on gradients (ADR 0003)', async () => {
      const fx = await harness.open('visual/ok.html');
      const passes: PassInput[] = [];
      fx.ctx.recordPass = (p) => passes.push(p);
      expect(await createVisualEngine().run(fx.ctx)).toEqual([]);
      await fx.close();
      const h2 = passes.find((p) => p.selector === 'body > main > div:nth-of-type(1) > h2');
      expect(h2).toMatchObject({ ruleId: 'visual/contrast-over-background', wcag: ['1.4.3'] });
      expect(h2?.evidence?.data).toMatchObject({
        method: 'real-pixel',
        background: 'background-image',
      });
    });

    it('measures a tooltip and the text it covers, which axe cannot resolve', async () => {
      const fx = await harness.open('visual/hover-content-not-hoverable-ok.html');
      await fx.page.focus('#shipping-info');
      const passes: PassInput[] = [];
      fx.ctx.recordPass = (p) => passes.push(p);
      await createVisualEngine().run(fx.ctx);
      await fx.close();
      const reasons = Object.fromEntries(
        passes.map((p) => [p.selector, p.evidence?.data?.['background']]),
      );
      expect(reasons).toMatchObject({ '#shipping-tip': 'overlap', 'body > main > p': 'obscured' });
    });

    it('does not duplicate axe on plain solid-color contrast', async () => {
      expectNoFinding(await scan('static/low-contrast.html'), {
        ruleId: 'visual/contrast-over-background',
      });
    });

    describe('text the pixel pass used to skip (#188)', () => {
      const passesOn = async (page: string): Promise<PassInput[]> => {
        const fx = await harness.open(page);
        const passes: PassInput[] = [];
        fx.ctx.recordPass = (p) => passes.push(p);
        expect(await createVisualEngine().run(fx.ctx)).toEqual([]);
        await fx.close();
        return passes;
      };

      it('measures a heading whose color is written in oklch', async () => {
        const f = expectFinding(await scan('visual/contrast-modern-color.html'), {
          ruleId: 'visual/contrast-over-background',
          selector: '#hero-title',
        });
        expect(f.tier).toBe('violation');
        expect(f.evidence.data).toMatchObject({
          method: 'real-pixel',
          threshold: 3,
          color: 'oklch(0.97 0.01 90)',
        });
        expect(f.evidence.data?.['median']).toBeLessThan(1.5);
      });

      it('records passes for oklch and color-mix() text (ADR 0003)', async () => {
        const passes = await passesOn('visual/contrast-modern-color-ok.html');
        const bySelector = Object.fromEntries(passes.map((p) => [p.selector, p.evidence?.data]));
        expect(bySelector['#hero-title']).toMatchObject({ color: 'oklch(0.99 0 0)' });
        // color-mix() is reported by Chromium as color(srgb ...).
        expect(String(bySelector['#hero-note']?.['color'])).toMatch(/^color\(srgb /);
      });

      it('measures text inside an open shadow root', async () => {
        const f = expectFinding(await scan('visual/contrast-in-shadow-root.html'), {
          ruleId: 'visual/contrast-over-background',
          selector: '#spring-promo >>> #promo-title',
        });
        expect(f.tier).toBe('violation');
        expect(f.evidence.data?.['median']).toBeLessThan(1.5);
      });

      it('measures text inside a same-origin frame, where the frame shows it', async () => {
        const f = expectFinding(await scan('visual/contrast-in-frame.html'), {
          ruleId: 'visual/contrast-over-background',
          selector: '#promo-frame >>> #frame-title',
        });
        expect(f.tier).toBe('violation');
        expect(f.evidence.data?.['median']).toBeLessThan(1.5);
      });

      it('records passes inside shadow roots and frames, with the selectors axe uses', async () => {
        // The same selector form as engine-static's flattened axe targets, so a pass settles
        // axe's "background could not be determined" question for that text.
        expect(
          (await passesOn('visual/contrast-in-shadow-root-ok.html')).map((p) => p.selector),
        ).toEqual(['#spring-promo >>> #promo-title']);
        expect((await passesOn('visual/contrast-in-frame-ok.html')).map((p) => p.selector)).toEqual(
          ['#promo-frame >>> #frame-title'],
        );
      });

      describe('text over a moving background (#188 lead 3)', () => {
        const frameData = (f: Finding) => f.evidence.data?.['frames'] as Record<string, unknown>;

        it('is a violation when the text fails in every stepped frame', async () => {
          const findings = await scan('visual/contrast-moving-background.html');
          for (const selector of ['#hero-title', '#hero-caption']) {
            const f = expectFinding(findings, {
              ruleId: 'visual/contrast-over-background',
              selector,
            });
            expect(f.tier).toBe('violation');
            expect(frameData(f)).toMatchObject({
              count: 8,
              windowMs: 8000,
              mode: 'stepped',
              failing: 8,
              measured: 8,
            });
            expect(f.evidence.data?.['median']).toBeLessThan(1.5);
            expect(f.message).toContain('in all 8 frames');
          }
        });

        it('is likely when only the pale slide of a slideshow fails, with each frame listed', async () => {
          const findings = await scan('visual/contrast-moving-carousel.html');
          for (const selector of ['#promo-title', '#promo-caption']) {
            const f = expectFinding(findings, {
              ruleId: 'visual/contrast-over-background',
              selector,
            });
            expect(f.tier).toBe('likely');
            const frames = frameData(f);
            expect(frames).toMatchObject({ count: 8, mode: 'stepped', failing: 3, measured: 8 });
            // The pale slide shows from 3 to 6 seconds of its 9-second cycle.
            expect(frames['worstAtMs']).toBeGreaterThanOrEqual(3000);
            expect(frames['worstAtMs']).toBeLessThan(6000);
            expect(frames['ratios']).toHaveLength(8);
          }
        });

        it('gives the same verdict on every run', async () => {
          const tiers = async () =>
            (await scan('visual/contrast-moving-carousel.html'))
              .filter((f) => f.ruleId === 'visual/contrast-over-background')
              .map(
                (f) => `${f.target.selector}:${f.tier}:${JSON.stringify(frameData(f)['ratios'])}`,
              )
              .sort();
          expect(await tiers()).toEqual(await tiers());
        });

        it('records a pass from every frame for text on a scrim, settling axe the same way', async () => {
          const passes = await passesOn('visual/contrast-moving-background-ok.html');
          const bySelector = Object.fromEntries(passes.map((p) => [p.selector, p.evidence?.data]));
          for (const selector of ['#hero-title', '#hero-caption']) {
            expect(bySelector[selector]).toMatchObject({
              method: 'real-pixel',
              background: 'background-image',
              frames: { count: 8, mode: 'stepped', failing: 0, measured: 8 },
            });
          }
        });

        it('puts the animations back as they were', async () => {
          // Only the contrast check, so no other check touches the page's animation.
          const only = Object.fromEntries(
            [...OTHER_CHECKS, 'motion'].filter((c) => c !== 'contrast').map((c) => [c, false]),
          );
          const fx = await harness.open('visual/contrast-moving-background.html', {
            config: { visual: only },
          });
          await createVisualEngine().run(fx.ctx);
          const state = await fx.page.evaluate(() =>
            document.getAnimations().map((a) => a.playState),
          );
          await fx.close();
          expect(state).toEqual(['running']);
        });
      });

      it('reports a faint arrow that is all its link shows (1.4.11)', async () => {
        const f = expectFinding(await scan('visual/symbol-contrast.html'), {
          ruleId: 'visual/symbol-contrast',
          selector: '#next-offers',
        });
        expect(f.tier).toBe('likely');
        expect(f.wcag).toEqual(['1.4.11']);
        expect(f.evidence.data).toMatchObject({
          method: 'real-pixel',
          threshold: 3,
          content: 'symbols',
          background: 'solid',
          alone: true,
        });
        expect(f.evidence.data?.['median']).toBeLessThan(2);
      });

      it('reports a faint close letter used as an icon (1.4.11, ACT afw4f7)', async () => {
        const f = expectFinding(await scan('visual/symbol-contrast.html'), {
          ruleId: 'visual/symbol-contrast',
          selector: '#close-notice',
        });
        expect(f.tier).toBe('likely');
        expect(f.evidence.data).toMatchObject({ iconLetter: true, alone: true, threshold: 3 });
        expect(f.evidence.data?.['median']).toBeLessThan(3);
      });

      it('records passes for symbols on a solid background, settling axe questions', async () => {
        const passes = await passesOn('visual/symbol-contrast-ok.html');
        const bySelector = Object.fromEntries(passes.map((p) => [p.selector, p]));
        // #close-promo: a close button's "X" named "Close", 3.66:1 (ACT afw4f7 Passed Example 7).
        for (const selector of [
          '#next-offers',
          '#in-stock-mark',
          '#rating-stars',
          '#close-promo',
        ]) {
          expect(bySelector[selector]).toMatchObject({
            ruleId: 'visual/symbol-contrast',
            wcag: ['1.4.3', '1.4.11'],
          });
        }
        // 3.4:1 is below the 4.5:1 text bar and above the 3:1 non-text bar.
        expect(bySelector['#rating-stars']?.evidence?.data?.['median']).toBeGreaterThan(3);
        expect(bySelector['#rating-stars']?.evidence?.data?.['median']).toBeLessThan(4.5);
      });

      it('measures placeholders, a faint one and one faded with opacity', async () => {
        const findings = await scan('visual/placeholder-contrast.html');
        const email = expectFinding(findings, {
          ruleId: 'visual/placeholder-contrast',
          selector: '#newsletter-email',
        });
        expect(email.tier).toBe('violation');
        expect(email.evidence.data).toMatchObject({
          method: 'real-pixel',
          part: 'placeholder',
          threshold: 4.5,
          suggestedColor: expect.stringMatching(/^#[0-9a-f]{6}$/),
        });
        expect(email.evidence.data?.['median']).toBeLessThan(2.5);
        expect(email.fix).toContain('::placeholder');
        const search = expectFinding(findings, {
          ruleId: 'visual/placeholder-contrast',
          selector: '#shop-search',
        });
        expect(search.evidence.data?.['median']).toBeLessThan(2);
        expect(search.fix).toContain('Remove the opacity');
      });

      it('measures link text on hover and button text on keyboard focus (#188 item 3)', async () => {
        const findings = await scan('visual/hover-focus-text-contrast.html');
        const link = expectFinding(findings, {
          ruleId: 'visual/hover-focus-text-contrast',
          selector: '#plans-link',
        });
        expect(link.tier).toBe('violation');
        expect(link.evidence.data).toMatchObject({
          method: 'real-pixel',
          state: 'hover',
          states: ['hover'],
          threshold: 4.5,
          control: 'link',
          suggestedColor: expect.stringMatching(/^#[0-9a-f]{6}$/),
        });
        expect(link.evidence.data?.['median']).toBeLessThan(2.5);
        expect(link.evidence.data?.['restMedian']).toBeGreaterThan(4.5);
        expect(link.fix).toContain('`:hover`');
        const button = expectFinding(findings, {
          ruleId: 'visual/hover-focus-text-contrast',
          selector: '#join-button',
        });
        expect(button.tier).toBe('violation');
        expect(button.evidence.data).toMatchObject({
          state: 'focus',
          states: ['focus'],
          control: 'button',
        });
        expect(button.evidence.data?.['median']).toBeLessThan(2.5);
        expect(
          findings.filter((f) => f.ruleId === 'visual/hover-focus-text-contrast'),
        ).toHaveLength(2);
      });

      /** Scans a page and keeps the rule's `cap` gaps (ADR 0026). */
      const scanWithGaps = async (path: string, config?: Record<string, unknown>) => {
        const gaps: string[] = [];
        const fx = await harness.open(path, config ? { config: { visual: config } } : {});
        const findings = await createVisualEngine().run({
          ...fx.ctx,
          reportIncomplete: (reason, options) => {
            if (options?.ruleId === 'visual/hover-focus-text-contrast') gaps.push(reason);
          },
        });
        await fx.close();
        return { findings, gaps };
      };

      it('reaches the twelfth of fourteen link styles: the pre-pass skips styles that look as at rest', async () => {
        const { findings, gaps } = await scanWithGaps(
          'visual/hover-focus-text-contrast-styles.html',
        );
        const link = expectFinding(findings, {
          ruleId: 'visual/hover-focus-text-contrast',
          selector: '#oregano-link',
        });
        expect(link.tier).toBe('violation');
        expect(link.evidence.data).toMatchObject({ state: 'hover', control: 'link' });
        expect(link.evidence.data?.['median']).toBeLessThan(2.5);
        expect(
          findings.filter((f) => f.ruleId === 'visual/hover-focus-text-contrast'),
        ).toHaveLength(1);
        expect(gaps).toEqual([]);
      });

      it('covers twenty readable link styles without a cap gap', async () => {
        const { findings, gaps } = await scanWithGaps(
          'visual/hover-focus-text-contrast-styles-ok.html',
        );
        expectNoFinding(findings, { ruleId: 'visual/hover-focus-text-contrast' });
        expect(gaps).toEqual([]);
      });

      it('measures a shared failing focus look on each control, so each keeps its finding', async () => {
        const { findings, gaps } = await scanWithGaps(
          'visual/hover-focus-text-contrast-shared.html',
        );
        for (const selector of ['#adult-tickets', '#child-tickets']) {
          const button = expectFinding(findings, {
            ruleId: 'visual/hover-focus-text-contrast',
            selector,
          });
          expect(button.tier).toBe('violation');
          expect(button.evidence.data).toMatchObject({ state: 'focus', control: 'button' });
          expect(button.evidence.data?.['median']).toBeLessThan(3);
        }
        expect(
          findings.filter((f) => f.ruleId === 'visual/hover-focus-text-contrast'),
        ).toHaveLength(2);
        // Sixteen link styles share one hover and one focus look: covered, not a gap.
        expect(gaps).toEqual([]);
      });

      it('covers sixteen link styles that share their hover and focus looks, within a cap of three', async () => {
        const { findings, gaps } = await scanWithGaps(
          'visual/hover-focus-text-contrast-shared-ok.html',
          { maxHoverFocusContrast: 3 },
        );
        expectNoFinding(findings, { ruleId: 'visual/hover-focus-text-contrast' });
        expect(gaps).toEqual([]);
      });

      it('hovers a link that wraps across lines on its first line box', async () => {
        // The middle of the link's bounding box, and the points around it, are on the plain text
        // or between the lines: only its first line box gives the pointer a place on the link.
        const { findings, gaps } = await scanWithGaps(
          'visual/hover-focus-text-contrast-wrapped.html',
        );
        const link = expectFinding(findings, {
          ruleId: 'visual/hover-focus-text-contrast',
          selector: '#help-link',
        });
        expect(link.tier).toBe('violation');
        expect(link.evidence.data).toMatchObject({ state: 'hover', control: 'link' });
        expect(link.evidence.data?.['median']).toBeLessThan(3);
        expect(gaps).toEqual([]);
      });

      it('leaves the hover and focus check off with maxHoverFocusContrast 0', async () => {
        expectNoFinding(
          await scan('visual/hover-focus-text-contrast.html', { maxHoverFocusContrast: 0 }),
          { ruleId: 'visual/hover-focus-text-contrast' },
        );
      });

      it('measures text added with ::before and ::after, and names the rule that colors it', async () => {
        const findings = await scan('visual/generated-text-contrast.html');
        const badge = expectFinding(findings, {
          ruleId: 'visual/generated-text-contrast',
          selector: '#ridge-runner',
        });
        expect(badge.tier).toBe('violation');
        expect(badge.evidence.data).toMatchObject({ part: 'after', threshold: 4.5 });
        expect(badge.evidence.data?.['colorRule']).toMatchObject({
          selector: '[data-badge]::after',
          property: 'color',
          value: '#c4c4c4',
        });
        expect(badge.fix).toContain('`[data-badge]::after { color: #c4c4c4 }`');
        const tag = expectFinding(findings, {
          ruleId: 'visual/generated-text-contrast',
          selector: '#fell-card',
        });
        expect(tag.evidence.data).toMatchObject({ part: 'before' });
        expect(tag.evidence.data?.['median']).toBeLessThan(2);
      });

      it('measures gradient text from the gradient that fills its glyphs', async () => {
        const f = expectFinding(await scan('visual/contrast-gradient-text.html'), {
          ruleId: 'visual/contrast-over-background',
          selector: '#sale-title',
        });
        expect(f.tier).toBe('violation');
        expect(f.evidence.data).toMatchObject({ part: 'gradient', threshold: 3 });
        expect(f.evidence.data?.['median']).toBeLessThan(1.5);
        expect(f.fix).toContain('gradient colors');
      });

      it("records a pass for dark gradient text, settling axe's gradient question", async () => {
        const passes = await passesOn('visual/contrast-gradient-text-ok.html');
        expect(passes.find((p) => p.selector === '#sale-title')).toMatchObject({
          ruleId: 'visual/contrast-over-background',
          wcag: ['1.4.3'],
          evidence: { data: { part: 'gradient' } },
        });
      });

      it('never records a pass for a placeholder or generated text', async () => {
        const passes = [
          ...(await passesOn('visual/placeholder-contrast-ok.html')),
          ...(await passesOn('visual/generated-text-contrast-ok.html')),
        ];
        expect(passes).toEqual([]);
      });

      it('names a suggested color and the CSS rule in the fix for text over an image', async () => {
        const f = expectFinding(await scan('visual/contrast-over-image.html'), {
          ruleId: 'visual/contrast-over-background',
          selector: '#hero-title',
        });
        expect(f.evidence.data).toMatchObject({
          suggestedColor: expect.stringMatching(/^#[0-9a-f]{6}$/),
          colorRule: { selector: '#hero-title', property: 'color' },
        });
        expect(f.fix).toMatch(/The nearest color with the same hue is #[0-9a-f]{6}, darker/);
      });

      it('walks open shadow roots in tree order (the composed tree)', async () => {
        const fx = await harness.open('visual/contrast-in-shadow-root.html');
        await ensureHelpers(fx.page);
        await fx.page.evaluate(installComposedTree);
        const walk = await fx.page.evaluate(() => {
          const C = window.__ca11yComposed;
          const els = C.elements();
          const host = document.getElementById('spring-promo') as Element;
          const title = els.find((e) => e.id === 'promo-title') as Element;
          const hero = title.parentElement as Element;
          return {
            ids: els.map((e) => e.id).filter(Boolean),
            selector: C.selector(title),
            heroParentIsHost: C.parent(hero) === host,
            hostContainsTitle: C.contains(host, title),
            closestMain: C.closest(title, 'main')?.localName,
            inShadow: C.root(title) !== document,
            frame: C.frame(title),
          };
        });
        await fx.close();
        expect(walk).toEqual({
          ids: ['spring-promo', 'promo-title'],
          selector: '#spring-promo >>> #promo-title',
          heroParentIsHost: true,
          hostContainsTitle: true,
          closestMain: 'main',
          inShadow: true,
          frame: { x: 0, y: 0 },
        });
      });

      it('walks same-origin frames and places their content in the top viewport', async () => {
        const fx = await harness.open('visual/contrast-in-frame.html');
        for (const frame of fx.page.frames()) await ensureFrameHelpers(frame);
        await fx.page.evaluate(installComposedTree);
        const walk = await fx.page.evaluate(() => {
          const C = window.__ca11yComposed;
          const els = C.elements();
          const frame = document.getElementById('promo-frame') as HTMLIFrameElement;
          const title = els.find((e) => e.id === 'frame-title') as Element;
          const r = frame.getBoundingClientRect();
          return {
            ids: els.map((e) => e.id).filter(Boolean),
            selector: C.selector(title),
            rootParentIsFrame: C.parent(title.ownerDocument.documentElement) === frame,
            frameContainsTitle: C.contains(frame, title),
            frames: C.frameDocuments().length,
            color: C.style(title).color,
            offset: C.frame(title),
            frameBox: { x: r.x, y: r.y, width: frame.clientWidth, height: frame.clientHeight },
          };
        });
        await fx.close();
        expect(walk).toMatchObject({
          ids: ['promo-frame', 'frame-title'],
          selector: '#promo-frame >>> #frame-title',
          rootParentIsFrame: true,
          frameContainsTitle: true,
          frames: 1,
          color: 'rgb(255, 255, 255)',
        });
        // The frame has no border or padding: its content starts at its box.
        expect(walk.offset).toEqual({
          x: walk.frameBox.x,
          y: walk.frameBox.y,
          bounds: walk.frameBox,
        });
      });
    });

    it('finds a faint field border', async () => {
      const f = expectFinding(await scan('visual/non-text-contrast.html'), {
        ruleId: 'visual/non-text-contrast',
        selector: '#signup-email',
      });
      expect(f.tier).toBe('likely');
      // #194 item 5: the rule that sets the border color and the nearest passing color.
      const { colorRule, suggestedColor } = f.evidence.data as {
        colorRule: { selector: string; property: string; value: string };
        suggestedColor: string;
      };
      expect(colorRule).toMatchObject({ selector: '#signup-email', property: 'border' });
      expect(colorRule.value).toContain('#dddddd');
      expect(suggestedColor).toMatch(/^#[0-9a-f]{6}$/);
      expect(f.fix).toContain('`#signup-email { border: 1px solid #dddddd }`');
      expect(f.fix).toContain(`The nearest color with the same hue is ${suggestedColor}, darker`);
    });

    it('names the box-shadow behind a faint ring in the fix (#194 item 5)', async () => {
      const f = expectFinding(await scan('visual/non-text-contrast-ring.html'), {
        ruleId: 'visual/non-text-contrast',
        selector: '#signup-email',
      });
      expect(f.fix).toContain('box-shadow ring color');
      expect(f.fix).toContain('box-shadow: 0 0 0 1px #dddddd');
    });

    it('asks about informative graphics with no part at 3:1 (#194 item 4)', async () => {
      const findings = await scan('visual/graphic-contrast.html');
      for (const selector of ['#delivered-icon', '#orders-chart', '#secure-icon']) {
        const f = expectFinding(findings, { ruleId: 'visual/graphic-contrast', selector });
        expect(f.tier).toBe('needs-review');
        expect(f.wcag).toEqual(['1.4.11']);
        expect(f.question).toMatch(/\?$/);
        const { strongestRatio } = f.evidence.data as { strongestRatio: number };
        expect(strongestRatio).toBeLessThan(2);
      }
      // The chart's dark labels are text and are hidden while it is measured.
      const chart = expectFinding(findings, {
        ruleId: 'visual/graphic-contrast',
        selector: '#orders-chart',
      });
      expect((chart.evidence.data as { graphic: string }).graphic).toBe('svg');
      expect(chart.message).toContain('Orders per month');
    });

    it('asks about the faint part of a chart whose axis is dark, and a faint link icon (#562)', async () => {
      const findings = await scan('visual/graphic-contrast-parts.html');
      // SVG: the pale data line, measured on its own after the dark axis is left out as a guide.
      const svg = expectFinding(findings, {
        ruleId: 'visual/graphic-contrast',
        selector: '#returns-chart',
      });
      expect(svg.tier).toBe('needs-review');
      expect(svg.question).toMatch(/\?$/);
      expect(svg.question).toContain('#a6c8e8');
      const svgData = svg.evidence.data as {
        method: string;
        strongestRatio: number;
        faintPart: { color: string; kind: string; ratio: number };
      };
      expect(svgData.method).toBe('real-pixel-parts');
      expect(svgData.strongestRatio).toBeGreaterThan(3);
      expect(svgData.faintPart).toMatchObject({ color: '#a6c8e8', kind: 'line' });
      expect(svgData.faintPart.ratio).toBeLessThan(2);
      // Canvas named as a line chart: read colour by colour.
      const canvas = expectFinding(findings, {
        ruleId: 'visual/graphic-contrast',
        selector: '#refunds-chart',
      });
      const canvasData = canvas.evidence.data as {
        method: string;
        faintPart: { kind: string; ratio: number };
      };
      expect(canvasData.method).toBe('real-pixel-colors');
      expect(canvasData.faintPart.kind).toBe('color');
      expect(canvasData.faintPart.ratio).toBeLessThan(2);
      // The icon of an icon-only link, measured whole like other icons.
      const icon = expectFinding(findings, {
        ruleId: 'visual/graphic-contrast',
        selector: '#home-icon',
      });
      expect((icon.evidence.data as { graphic: string }).graphic).toBe('link-icon');
      expect(icon.message).toContain('"Home"');
      expect(findings.filter((f) => f.ruleId === 'visual/graphic-contrast')).toHaveLength(3);
    });

    it('measures a box-shadow ring as the border of a borderless field (#194)', async () => {
      const f = expectFinding(await scan('visual/non-text-contrast-ring.html'), {
        ruleId: 'visual/non-text-contrast',
        selector: '#signup-email',
      });
      expect(f.tier).toBe('likely');
      // The #ddd ring (about 1.36:1), measured where it is drawn just outside the field.
      const { borderRatios, ringWidth } = f.evidence.data as {
        borderRatios: number[];
        ringWidth: number;
      };
      expect(Math.max(...borderRatios)).toBeLessThan(2);
      expect(ringWidth).toBe(1);
      expect(f.message).toContain('box-shadow ring');
    });

    it('finds a faint field border in an open dialog on a scrolled page', async () => {
      const f = expectFinding(await scan('visual/non-text-contrast-dialog.html'), {
        ruleId: 'visual/non-text-contrast',
        selector: '#newsletter-email',
      });
      expect(f.tier).toBe('likely');
      // The real #ddd border (about 1.36:1), not the white page under where the dialog would be.
      const { borderRatios } = f.evidence.data as { borderRatios: number[] };
      expect(Math.max(...borderRatios)).toBeCloseTo(1.36, 1);
    });

    // #103: the remaining capture gaps after the dialog fix.
    it('measures a focused field without its focus ring, then puts focus back', async () => {
      const fx = await harness.open('visual/non-text-contrast-focused.html');
      const findings = await createVisualEngine().run(fx.ctx);
      const focused = await fx.page.evaluate(() => document.activeElement?.id);
      await fx.close();
      const f = expectFinding(findings, {
        ruleId: 'visual/non-text-contrast',
        selector: '#signin-email',
      });
      // The resting #ccc border (about 1.6:1), not the 3px focus ring around it.
      const { borderRatios } = f.evidence.data as { borderRatios: number[] };
      expect(Math.max(...borderRatios)).toBeCloseTo(1.6, 1);
      expect(focused).toBe('signin-email');
    });

    it('measures text on a gradient in an open dialog on a scrolled page from the screen', async () => {
      const fx = await harness.open('visual/non-text-contrast-tall-ok.html');
      const passes: PassInput[] = [];
      fx.ctx.recordPass = (p) => passes.push(p);
      expect(await createVisualEngine().run(fx.ctx)).toEqual([]);
      await fx.close();
      expect(passes.find((p) => p.selector === '#feedback > form > p')).toMatchObject({
        ruleId: 'visual/contrast-over-background',
        evidence: { data: { method: 'real-pixel', background: 'background-image' } },
      });
    });

    it('puts back the scroll position of the page and of a dialog that scrolls inside itself', async () => {
      const fx = await harness.open('visual/non-text-contrast-tall-ok.html', {
        config: {
          visual: {
            reflow: false,
            textResize: false,
            textSpacing: false,
            targetSize: false,
            hover: false,
            motion: false,
            orientation: false,
          },
        },
      });
      const scroll = () =>
        fx.page.evaluate(() => [window.scrollY, document.getElementById('feedback')!.scrollTop]);
      const before = await scroll();
      await createVisualEngine().run(fx.ctx);
      const after = await scroll();
      await fx.close();
      expect(before).toEqual([1200, 0]);
      expect(after).toEqual(before);
    });

    describe('custom controls, shadow roots and browser defaults (#194)', () => {
      const only = {
        ...Object.fromEntries(OTHER_CHECKS.map((c) => [c, false])),
        motion: false,
        nonTextContrast: true,
      };

      it('finds a faint custom checkbox drawn by the span after a hidden input', async () => {
        const f = expectFinding(await scan('visual/non-text-contrast-checkbox.html', only), {
          ruleId: 'visual/non-text-contrast',
          selector: '#terms-box',
        });
        expect(f.tier).toBe('likely');
        expect(f.evidence.data).toMatchObject({ control: 'checkbox', drawn: 'sibling' });
        const { borderRatios } = f.evidence.data as { borderRatios: number[] };
        expect(Math.max(...borderRatios)).toBeCloseTo(1.6, 1);
      });

      it('finds faint round radio buttons and puts the checked one back', async () => {
        const fx = await harness.open('visual/non-text-contrast-radio.html', {
          config: { visual: only },
        });
        const findings = await createVisualEngine().run(fx.ctx);
        const checked = await fx.page.evaluate(
          () => (document.querySelector('input[name="delivery"]:checked') as HTMLInputElement).id,
        );
        await fx.close();
        for (const selector of ['#delivery-standard', '#delivery-express']) {
          const f = expectFinding(findings, { ruleId: 'visual/non-text-contrast', selector });
          expect(f.evidence.data).toMatchObject({ control: 'radio' });
        }
        // The dot is clear (6.4:1), so the checked state is not reported.
        expectNoFinding(findings, { ruleId: 'visual/state-change-contrast' });
        expect(checked).toBe('delivery-standard');
      });

      it('finds a faint switch', async () => {
        const f = expectFinding(await scan('visual/non-text-contrast-switch.html', only), {
          ruleId: 'visual/non-text-contrast',
          selector: '#dark-mode',
        });
        expect(f.evidence.data).toMatchObject({ control: 'switch' });
      });

      it('finds a faint slider and a thumb that barely stands out, and puts the value back', async () => {
        const fx = await harness.open('visual/non-text-contrast-slider.html', {
          config: { visual: only },
        });
        const findings = await createVisualEngine().run(fx.ctx);
        const value = await fx.page.evaluate(
          () => (document.getElementById('volume') as HTMLInputElement).value,
        );
        await fx.close();
        const f = expectFinding(findings, {
          ruleId: 'visual/non-text-contrast',
          selector: '#volume',
        });
        expect((f.evidence.data as { iconRatio: number }).iconRatio).toBeLessThan(3);
        expectFinding(findings, { ruleId: 'visual/state-change-contrast', selector: '#volume' });
        expect(value).toBe('5');
      });

      it('finds a checked state drawn only with a faint fill (#194 item 2)', async () => {
        const fx = await harness.open('visual/state-change-contrast.html', {
          config: { visual: only },
        });
        const findings = await createVisualEngine().run(fx.ctx);
        const checked = await fx.page.evaluate(
          () => (document.getElementById('updates') as HTMLInputElement).checked,
        );
        await fx.close();
        const f = expectFinding(findings, {
          ruleId: 'visual/state-change-contrast',
          selector: '#updates',
        });
        expect(f.tier).toBe('likely');
        expect(f.evidence.data).toMatchObject({ strongPixels: 0 });
        // Its border is clear: only the state is reported.
        expectNoFinding(findings, { ruleId: 'visual/non-text-contrast' });
        expect(checked).toBe(false);
      });

      it('finds a faint field inside an open shadow root, with the selector axe uses', async () => {
        const findings = await scan('visual/non-text-contrast-shadow.html', only);
        const f = findings.find((x) => x.ruleId === 'visual/non-text-contrast');
        expect(f?.target.selector).toBe('#email-field >>> #email');
      });

      it('records a pass for a borderless field whose fill stands out from its label area', async () => {
        const fx = await harness.open('visual/non-text-contrast-label-above-ok.html', {
          config: { visual: only },
        });
        const passes: PassInput[] = [];
        fx.ctx.recordPass = (p) => passes.push(p);
        expect(await createVisualEngine().run(fx.ctx)).toEqual([]);
        await fx.close();
        expect(passes.find((p) => p.selector === '#q')).toMatchObject({
          ruleId: 'visual/non-text-contrast',
          evidence: { data: { cue: 'fill-against-label-area' } },
        });
      });
    });

    describe('state indicators of ARIA widgets (#194 item 2b)', () => {
      const only = {
        ...Object.fromEntries(OTHER_CHECKS.map((c) => [c, false])),
        motion: false,
        nonTextContrast: true,
      };

      it('finds a selected tab marked only by a faint underline', async () => {
        const fx = await harness.open('visual/state-indicator-contrast.html', {
          config: { visual: only },
        });
        const findings = await createVisualEngine().run(fx.ctx);
        const selected = await fx.page.evaluate(() =>
          Array.from(document.querySelectorAll('[role=tab]')).map((t) =>
            t.getAttribute('aria-selected'),
          ),
        );
        await fx.close();
        const f = expectFinding(findings, {
          ruleId: 'visual/state-indicator-contrast',
          selector: '#tab-overview',
        });
        expect(f.tier).toBe('violation');
        expect(f.wcag).toEqual(['1.4.11']);
        expect(f.evidence.data).toMatchObject({
          attribute: 'aria-selected',
          comparedWith: '#tab-sizes',
          verified: true,
          strongPixels: 0,
        });
        const { adjacentRatio } = f.evidence.data as { adjacentRatio: number };
        expect(adjacentRatio).toBeLessThan(2);
        // Put back as it was.
        expect(selected).toEqual(['true', 'false', 'false']);
      });

      it('finds a switch whose on state is only a faint thumb position', async () => {
        const fx = await harness.open('visual/state-indicator-contrast-switch.html', {
          config: { visual: only },
        });
        const findings = await createVisualEngine().run(fx.ctx);
        const checked = await fx.page.evaluate(() =>
          Array.from(document.querySelectorAll('[role=switch]')).map((t) =>
            t.getAttribute('aria-checked'),
          ),
        );
        await fx.close();
        const f = expectFinding(findings, {
          ruleId: 'visual/state-indicator-contrast',
          selector: '#email-alerts',
        });
        expect(f.tier).toBe('violation');
        expect(f.evidence.data).toMatchObject({
          attribute: 'aria-checked',
          comparedWith: '#text-alerts',
          verified: true,
        });
        // The switch's edge is clear: only its state is reported.
        expectNoFinding(findings, { ruleId: 'visual/non-text-contrast' });
        expect(checked).toEqual(['true', 'false']);
      });

      it('asks about a pressed button shown only by a pale background', async () => {
        // The states engine's 1.4.1 barrier page: the "List" button turns from #f3f4f6 to #dbeafe.
        const f = expectFinding(await scan('states/selected-color-only.html', only), {
          ruleId: 'visual/state-indicator-contrast',
          selector: '#view-list',
        });
        expect(f.tier).toBe('needs-review');
        expect(f.evidence.data).toMatchObject({ attribute: 'aria-pressed', fill: true });
        expect(f.question).toMatch(/\?$/);
      });
    });
  });

  describe('links told apart by color alone (1.4.1)', () => {
    const only = {
      ...Object.fromEntries(OTHER_CHECKS.map((c) => [c, false])),
      motion: false,
      linkColor: true,
    };

    it('reports each link that only color sets apart, with the tier the evidence allows', async () => {
      const findings = await scan('visual/link-color-only.html', only);
      const tiers = Object.fromEntries(
        findings
          .filter((f) => f.ruleId === 'visual/link-color-only')
          .map((f) => [f.target.selector, [f.tier, f.evidence.data?.['kind']]]),
      );
      expect(tiers).toEqual({
        '#inline-low-contrast': ['violation', 'low-contrast'],
        '#own-line': ['needs-review', 'low-contrast'],
        '#same-style': ['needs-review', 'same-style'],
        '#no-hover-cue': ['needs-review', 'no-state-cue'],
        '#after-label': ['violation', 'low-contrast'],
        // F73: an underline that shows only on hover and focus doesn't help under 3:1.
        '#hover-only-underline': ['violation', 'low-contrast'],
      });
      const g183 = findings.find((f) => f.target.selector === '#no-hover-cue');
      expect(g183?.evidence.data).toMatchObject({ hoverCue: false, focusCue: true });
      expect(g183?.question).toBeTruthy();
    });

    it('finds the seeded WCAG 1.4.1 page that axe also catches', async () => {
      expectFinding(await scan('wcag/1-4-1-use-of-color.html', only), {
        ruleId: 'visual/link-color-only',
        selector: '#returns-link',
        tier: 'violation',
      });
    });

    it('records passes for links with a cue other than color (ADR 0003)', async () => {
      const fx = await harness.open('visual/link-color-only-ok.html', {
        config: { visual: only },
      });
      const passes: PassInput[] = [];
      fx.ctx.recordPass = (p) => passes.push(p);
      expect(await createVisualEngine().run(fx.ctx)).toEqual([]);
      await fx.close();
      const cues = Object.fromEntries(
        passes
          .filter((p) => p.ruleId === 'visual/link-color-only')
          .map((p) => [p.selector, p.evidence?.data?.['cues']]),
      );
      expect(cues).toEqual({
        '#underlined': ['underline'],
        '#own-line': ['underline'],
        '#g183': [],
        '#bold': ['weight'],
        '#bordered': ['border'],
        '#after-abbr': ['underline'],
        '#in-bordered-cell': ['border'],
        '#in-quote': ['border'],
      });
    });

    it('can be turned off', async () => {
      expectNoFinding(await scan('visual/link-color-only.html', { ...only, linkColor: false }));
    });
  });

  describe('target size (2.5.8)', () => {
    it('finds the packed 12px pagination links', async () => {
      const findings = await scan('visual/target-size.html');
      for (const id of ['#page-1', '#page-2', '#page-3', '#page-4'])
        expectFinding(findings, { ruleId: 'visual/target-size', selector: id, tier: 'violation' });
    });

    it('turns configured equivalent targets into needs-review', async () => {
      const f = expectFinding(
        await scan('visual/target-size.html', { targetSizeEquivalent: ['#page-2'] }),
        {
          ruleId: 'visual/target-size',
          selector: '#page-2',
        },
      );
      expect(f.tier).toBe('needs-review');
      expect(f.question).toBeTruthy();
    });

    it('names the neighbor the 24px circle touches and records why (#207 item 6)', async () => {
      const f = expectFinding(await scan('visual/target-size.html'), {
        ruleId: 'visual/target-size',
        selector: '#page-1',
      });
      expect(f.evidence.data).toMatchObject({
        width: 12,
        height: 12,
        neighbor: '#page-2',
        authorSized: true,
        reason: 'measured',
        // #207 lead 4: the pager rule's fixed width, and 24px links push the others along.
        suggestedCss: 'min-width: 24px; min-height: 24px',
        fixCheck: { width: 24, height: 24, clears: true, overlaps: [] },
      });
      expect(f.fix).toContain('#pager a');
    });

    it('asks about plain links at the browser default size (#207 item 2)', async () => {
      const findings = await scan('visual/target-size-default-links.html');
      for (const id of ['#guide-planting', '#guide-pruning', '#guide-watering']) {
        const f = expectFinding(findings, { ruleId: 'visual/target-size', selector: id });
        expect(f.tier).toBe('needs-review');
        expect(f.evidence.data).toMatchObject({ authorSized: false, reason: 'default-size' });
        expect(f.question).toBeTruthy();
      }
    });

    it('measures a custom checkbox through its label when the input is hidden (#207 item 3)', async () => {
      const findings = await scan('visual/target-size-custom-checkbox.html');
      for (const id of ['#pick-1', '#pick-2', '#pick-3']) {
        const f = expectFinding(findings, {
          ruleId: 'visual/target-size',
          selector: id,
          tier: 'violation',
        });
        expect(f.evidence.data).toMatchObject({ control: `#invoice-${id.slice(-1)}` });
      }
    });

    it('records a pass for the clear button whose ::after takes the click (#207 item 3)', async () => {
      const fx = await harness.open('visual/target-size-hit-area-ok.html');
      const passes: PassInput[] = [];
      fx.ctx.recordPass = (p) => passes.push(p);
      expect(await createVisualEngine().run(fx.ctx)).toEqual([]);
      await fx.close();
      const pass = passes.find(
        (p) => p.ruleId === 'visual/target-size' && p.selector === '#clear-search',
      );
      expect(pass?.evidence?.data).toMatchObject({ width: 16, height: 16, reason: 'hit-area' });
      expect(pass?.evidence?.data?.['hitWidth']).toBeGreaterThanOrEqual(24);
    });

    it('records a pass for tiny arrows with a large link to the same page (#207 item 5)', async () => {
      const fx = await harness.open('visual/target-size-equivalent-ok.html');
      const passes: PassInput[] = [];
      fx.ctx.recordPass = (p) => passes.push(p);
      expect(await createVisualEngine().run(fx.ctx)).toEqual([]);
      await fx.close();
      expect(
        passes.find((p) => p.ruleId === 'visual/target-size' && p.selector === '#mini-next')
          ?.evidence?.data,
      ).toMatchObject({ reason: 'equivalent-href', equivalent: '#next-page' });
    });

    it('finds the toolbar that shrinks at a phone width only with targetSizeNarrow (#207 item 4)', async () => {
      expectNoFinding(await scan('visual/target-size-phone-toolbar.html'));
      const findings = await scan('visual/target-size-phone-toolbar.html', {
        targetSizeNarrow: true,
      });
      for (const id of ['#tool-bold', '#tool-italic', '#tool-list']) {
        const f = expectFinding(findings, {
          ruleId: 'visual/target-size',
          selector: id,
          tier: 'violation',
        });
        expect(f.evidence.data).toMatchObject({ viewportWidth: 375 });
        expect(f.message).toContain('375 CSS px wide');
      }
    });

    it('asks about 14px clickable divs and fails tiny buttons in a web component (#207 lead 1)', async () => {
      const findings = await scan('visual/target-size-click-listeners.html');
      for (const id of ['#photo-like', '#photo-share', '#photo-delete']) {
        const f = expectFinding(findings, { ruleId: 'visual/target-size', selector: id });
        expect(f.tier).toBe('needs-review');
        expect(f.evidence.data).toMatchObject({ reason: 'listener-only', listenerOnly: true });
        expect(f.question).toMatch(/click listener/);
        expect(f.message).toContain('click listener');
      }
      for (const id of ['#photo-tools >>> #zoom-in', '#photo-tools >>> #zoom-out']) {
        const f = expectFinding(findings, { ruleId: 'visual/target-size', selector: id });
        expect(f.tier).toBe('violation');
        expect(f.evidence.data).toMatchObject({ width: 16, height: 16, inShadow: true });
        expect(f.message).toContain('web component');
      }
    });

    it('names the style sheet rule and token, and checks the min-size fix in the page (#207 lead 4)', async () => {
      const findings = await scan('visual/target-size-chips.html');
      for (const id of ['#chip-remove-size', '#chip-remove-colour', '#chip-remove-price']) {
        const f = expectFinding(findings, { ruleId: 'visual/target-size', selector: id });
        // The re-measure is evidence only: the tier stays the measured one.
        expect(f.tier).toBe('violation');
        expect(f.evidence.data).toMatchObject({
          reason: 'measured',
          suggestedCss: 'min-width: 24px; min-height: 24px',
          fixCheck: { width: 24, height: 24, clears: true, overlaps: [], newFailures: [] },
        });
        expect(f.evidence.data?.['spacingFix']).toBeUndefined();
        const rules = f.evidence.data?.['sizeRules'] as Record<string, unknown>[];
        expect(rules.slice(0, 2)).toMatchObject([
          {
            property: 'width',
            value: 'var(--chip-icon)',
            selector: '.chip-remove',
            source: 'target-size-chips.css line 45',
            customProperty: '--chip-icon',
            sheet: { url: expect.stringContaining('/_assets/target-size-chips.css'), line: 45 },
          },
          { property: 'height', selector: '.chip-remove', customProperty: '--chip-icon' },
        ]);
        expect(f.fix).toContain('`min-width: 24px; min-height: 24px`');
        expect(f.fix).toContain('in target-size-chips.css line 45');
        expect(f.fix).toContain('custom property --chip-icon');
        expect(f.fix).toContain('overlapped no other target');
      }
    });

    it('says when growing a pinned button in place would overlap its neighbor, and tries spacing (#207 lead 4)', async () => {
      const fx = await harness.open('visual/target-size-card-corner.html');
      const findings = await createVisualEngine().run(fx.ctx);
      // Every tried fix was put back exactly: the inline style the page had, and none where it had none.
      expect(
        await fx.page.evaluate(() =>
          ['#trip-favorite', '#trip-remove'].map((s) =>
            document.querySelector(s)?.getAttribute('style'),
          ),
        ),
      ).toEqual(['right: 26px', null]);
      await fx.close();

      const remove = expectFinding(findings, {
        ruleId: 'visual/target-size',
        selector: '#trip-remove',
        tier: 'violation',
      });
      expect(remove.evidence.data).toMatchObject({
        suggestedCss: 'min-width: 24px; min-height: 24px',
        fixCheck: { width: 24, height: 24, clears: true, overlaps: ['#trip-favorite'] },
        spacingFix: {
          px: 6,
          neighbor: '#trip-favorite',
          check: { clears: true, overlaps: [] },
        },
      });
      expect(remove.fix).toContain('then overlapped #trip-favorite');
      expect(remove.fix).toContain('leave 6px more space between it and #trip-favorite');
      expect(remove.fix).toContain(
        ".card-icon { width: 14px; height: 14px; padding: 0 }` in the page's <style> (line 22)",
      );

      const favorite = expectFinding(findings, {
        ruleId: 'visual/target-size',
        selector: '#trip-favorite',
        tier: 'violation',
      });
      expect(favorite.evidence.data).toMatchObject({
        fixCheck: { width: 24, height: 24, clears: true, overlaps: [] },
      });
      expect(favorite.evidence.data?.['spacingFix']).toBeUndefined();
    });

    it('fails tiny toolbar buttons inside a same-origin frame, placed in the top page (#562)', async () => {
      const findings = await scan('visual/target-size-in-frame.html');
      for (const id of ['#undo', '#redo', '#clear']) {
        const f = expectFinding(findings, {
          ruleId: 'visual/target-size',
          selector: `#reply-frame >>> ${id}`,
          tier: 'violation',
        });
        expect(f.evidence.data).toMatchObject({ width: 16, height: 16, inFrame: true });
        expect(f.message).toContain('inside a frame');
      }
    });

    it("places a frame's targets by its border, padding and place on the page (#562)", async () => {
      const fx = await harness.open('visual/target-size-in-frame.html');
      const findings = await createVisualEngine().run(fx.ctx);
      // The probe is installed now: read the targets as the rule saw them, and where the frame's
      // own document draws the undo button (the frame's 2px border and 8px padding, its body's
      // 6px padding).
      const seen = await fx.page.evaluate(() => {
        const frame = document.getElementById('reply-frame') as HTMLIFrameElement;
        const r = frame.getBoundingClientRect();
        const undo = window.__ca11yVisual
          .targets([])
          .find((t) => t.selector === '#reply-frame >>> #undo');
        return {
          box: undo?.box,
          inFrame: undo?.inFrame,
          expected: { x: r.x + window.scrollX + 10 + 6, y: r.y + window.scrollY + 10 + 6 },
        };
      });
      await fx.close();
      expect(seen.inFrame).toBe(true);
      expect(seen.box?.x).toBeCloseTo(seen.expected.x, 0);
      expect(seen.box?.y).toBeCloseTo(seen.expected.y, 0);
      const undo = expectFinding(findings, {
        ruleId: 'visual/target-size',
        selector: '#reply-frame >>> #undo',
      });
      // The circle touches the redo button 18px to the right, in the same frame.
      expect(undo.evidence.data).toMatchObject({ neighbor: '#reply-frame >>> #redo' });
    });

    it('skips a sandboxed frame it cannot read and marks the page view incomplete for the rule (#562)', async () => {
      const fx = await harness.open('blank.html', {
        config: {
          visual: { ...Object.fromEntries(OTHER_CHECKS.map((c) => [c, false])), targetSize: true },
        },
      });
      await fx.page.setContent(
        `<!doctype html><html lang="en"><head><title>Sandboxed frame</title></head><body><main>` +
          `<h1>Embedded tools</h1><iframe id="tools-frame" title="Tools" sandbox="allow-scripts" ` +
          `style="width: 240px; height: 80px" srcdoc="<button id='a' style='width:12px;height:12px'>a</button>` +
          `<button id='b' style='width:12px;height:12px'>b</button>"></iframe></main></body></html>`,
      );
      const gaps: string[] = [];
      const findings = await createVisualEngine().run({
        ...fx.ctx,
        reportIncomplete: (reason, options) => {
          if (options?.ruleId === 'visual/target-size') gaps.push(reason);
        },
      });
      await fx.close();
      expect(findings.filter((f) => f.target.selector.includes('>>>'))).toEqual([]);
      expect(gaps).toEqual(['incomplete']);
    });

    it('measures tiny children a parent listener acts on: likely with an action attribute, asked with a pointer only (#562)', async () => {
      const findings = await scan('visual/target-size-delegated.html');
      for (const id of ['#react-up', '#react-heart', '#react-laugh']) {
        const f = expectFinding(findings, { ruleId: 'visual/target-size', selector: id });
        expect(f.tier).toBe('likely');
        expect(f.evidence.data).toMatchObject({
          width: 16,
          height: 16,
          reason: 'delegated-action',
          delegated: 'action',
          delegatedFrom: '#reactions',
        });
        expect(f.question).toBeUndefined();
        expect(f.message).toContain('#reactions');
      }
      for (const id of ['#swatch-red', '#swatch-green', '#swatch-blue']) {
        const f = expectFinding(findings, { ruleId: 'visual/target-size', selector: id });
        expect(f.tier).toBe('needs-review');
        expect(f.evidence.data).toMatchObject({
          reason: 'delegated-cursor',
          delegated: 'cursor',
          delegatedFrom: '#labels',
        });
        expect(f.question).toMatch(/pointer cursor/);
      }
      // The parents themselves are 24px tall or more and hold the children: not targets.
      expectNoFinding(findings, { ruleId: 'visual/target-size', selector: '#reactions' });
      expectNoFinding(findings, { ruleId: 'visual/target-size', selector: '#labels' });
      expect(
        findings.filter((f) => f.ruleId === 'visual/target-size').map((f) => f.tier),
      ).not.toContain('violation');
    });

    it.each([
      ['visual/target-size-carousel-dots.html', ['#dot-1', '#dot-2', '#dot-3', '#dot-4']],
      ['visual/target-size-star-rating.html', ['#star-1', '#star-3', '#star-5']],
      ['visual/target-size-toast-close.html', ['#toast-close']],
      ['visual/target-size-sort-icons.html', ['#sort-date-up', '#sort-date-down']],
    ])('finds the seeded small targets on %s (#207 item 6)', async (page, ids) => {
      const findings = await scan(page);
      for (const id of ids)
        expectFinding(findings, { ruleId: 'visual/target-size', selector: id, tier: 'violation' });
    });
  });

  describe('content on hover or focus (1.4.13)', () => {
    it('finds a covering tooltip that Escape does not close', async () => {
      const f = expectFinding(await scan('visual/hover-content-not-dismissible.html'), {
        ruleId: 'visual/hover-content-not-dismissible',
        selector: '#help-trigger',
      });
      expect(f.tier).toBe('violation');
    });

    it('finds a tooltip that vanishes when the pointer moves to it', async () => {
      const findings = await scan('visual/hover-content-not-hoverable.html');
      expectFinding(findings, {
        ruleId: 'visual/hover-content-not-hoverable',
        selector: '#shipping-info',
      });
      expectNoFinding(findings, { ruleId: 'visual/hover-content-not-dismissible' });
    });

    it('finds a tooltip that hides itself', async () => {
      const findings = await scan('visual/hover-content-not-persistent.html');
      expectFinding(findings, {
        ruleId: 'visual/hover-content-not-persistent',
        selector: '#password-help',
      });
      expectNoFinding(findings, { ruleId: 'visual/hover-content-not-hoverable' });
    });

    // #211 item 1: triggers from listeners, and one of each component first.
    it('finds a tooltip built only by mouseenter and focus listeners', async () => {
      const f = expectFinding(await scan('visual/hover-content-script-tooltip.html'), {
        ruleId: 'visual/hover-content-not-dismissible',
        selector: '#delivery-info',
      });
      expect(f.evidence.data).toMatchObject({ source: 'listener' });
    });

    it('tests the one different help icon after eight copies, within the default cap', async () => {
      const findings = await scan('visual/hover-content-many-icons.html');
      const f = expectFinding(findings, {
        ruleId: 'visual/hover-content-not-dismissible',
        selector: '#export-help',
      });
      expect(f.evidence.data).toMatchObject({ triggersTested: 6 });
      // Taken in page order, the first six triggers would all be copies of the first icon.
      expect(Number(f.evidence.data?.['triggersFound'])).toBeGreaterThan(8);
      expect(findings.filter((x) => x.target.selector.startsWith('#tip-'))).toEqual([]);
    });

    // #211 item 2: each requirement in hover mode and in focus mode.
    it('finds a tooltip that only ignores Escape after it got focus', async () => {
      const f = expectFinding(await scan('visual/hover-content-escape-focus.html'), {
        ruleId: 'visual/hover-content-not-dismissible',
        selector: '#returns-help',
      });
      expect(f.evidence.data).toMatchObject({ mode: 'focus', modes: ['focus'] });
    });

    it('reports both modes when a tooltip fails in each', async () => {
      const f = expectFinding(await scan('visual/hover-content-not-persistent.html'), {
        ruleId: 'visual/hover-content-not-persistent',
        selector: '#password-help',
      });
      expect(f.evidence.data).toMatchObject({ modes: ['hover', 'focus'], clock: 'controlled' });
    });

    // #211 item 3: persistence on a controlled clock.
    it('finds a tooltip that hides after 3 seconds, without waiting 3 seconds', async () => {
      const started = Date.now();
      const findings = await scan('visual/hover-content-timer.html', {
        reflow: false,
        textResize: false,
        textSpacing: false,
        contrast: false,
        nonTextContrast: false,
        linkColor: false,
        targetSize: false,
        motion: false,
        orientation: false,
        animatedImages: false,
      });
      const f = expectFinding(findings, {
        ruleId: 'visual/hover-content-not-persistent',
        selector: '#sync-help',
      });
      expect(f.tier).toBe('likely');
      expect(f.evidence.data).toMatchObject({ waitedMs: 10_000 });
      // Two triggers, two modes, ten seconds each on the page's clock: far less in real time.
      expect(Date.now() - started).toBeLessThan(20_000);
    });

    // #211 item 4: the pointer path.
    it('proves a tooltip with no gap is not hoverable (violation, F95)', async () => {
      const f = expectFinding(await scan('visual/hover-content-bootstrap-tooltip.html'), {
        ruleId: 'visual/hover-content-not-hoverable',
        selector: '#promo-help',
      });
      expect(f.tier).toBe('violation');
      expect(f.evidence.data).toMatchObject({ gapPx: 0, pathInsideBoxes: true });
    });

    it('keeps a tooltip across a gap likely, with the gap recorded', async () => {
      const f = expectFinding(await scan('visual/hover-content-popover.html'), {
        ruleId: 'visual/hover-content-not-hoverable',
        selector: '#size-guide',
      });
      expect(f.tier).toBe('likely');
      expect(f.evidence.data).toMatchObject({ gapPx: 8, pathInsideBoxes: false });
    });

    it('existing gap fixture stays likely', async () => {
      const f = expectFinding(await scan('visual/hover-content-not-hoverable.html'), {
        ruleId: 'visual/hover-content-not-hoverable',
        selector: '#shipping-info',
      });
      expect(f.tier).toBe('likely');
    });

    // #211 lead 1: web-component tooltips, found and measured inside open shadow roots.
    it('finds tooltips inside web components and names them with host >>> path selectors', async () => {
      const findings = await scan('visual/hover-content-shadow-tooltip.html');
      const covering = expectFinding(findings, {
        ruleId: 'visual/hover-content-not-dismissible',
        selector: '#plan-help >>> #plan-trigger',
      });
      expect(covering.tier).toBe('violation');
      expect(covering.evidence.data).toMatchObject({
        source: 'describedby',
        content: '#plan-help >>> #plan-tip',
      });
      expect(covering.evidence.data?.['modes']).toEqual(['hover', 'focus']);
      const gap = expectFinding(findings, {
        ruleId: 'visual/hover-content-not-hoverable',
        selector: '#fee-info >>> #fee-trigger',
      });
      expect(gap.tier).toBe('likely');
      expect(gap.evidence.data).toMatchObject({ gapPx: 8, pathInsideBoxes: false });
      expectNoFinding(findings, { ruleId: 'visual/hover-content-not-persistent' });
      // The host repeats its button's tooltip: the same component, tested once.
      expect(findings.filter((f) => f.target.selector === '#plan-help')).toEqual([]);
    });

    // #211 lead 2: the magnifier case, measured again in the zoomed layouts.
    it('finds a tooltip that runs off the screen at 200% zoom and at 320 px (likely)', async () => {
      const fx = await harness.open('visual/hover-content-off-screen.html');
      const findings = await createVisualEngine().run(fx.ctx);
      const f = expectFinding(findings, {
        ruleId: 'visual/hover-content-off-screen',
        selector: '#delivery-info',
      });
      expect(f.tier).toBe('likely');
      expect(f.wcag).toEqual(['1.4.13']);
      expect(f.evidence.data?.['layoutsCut']).toEqual(['640x400', '320x256']);
      expect(f.evidence.data).toMatchObject({ layout: '640x400', content: '#delivery-tip' });
      expect(Number(f.evidence.data?.['offScreenPx'])).toBeGreaterThan(100);
      // A crop of the tooltip open in the zoomed layout.
      expect(f.evidence.screenshot).toMatch(/^memory:/);
      // The tooltip can be hovered, closes on Escape and stays: nothing else on the page fails.
      expect(findings.map((x) => x.ruleId)).toEqual(['visual/hover-content-off-screen']);
      // The viewport is put back afterwards.
      expect(fx.page.viewportSize()).toEqual({ width: 1280, height: 800 });
      await fx.close();
    });

    it('finds a tooltip that only runs off the screen at 512 × 320 (200% of 1024 × 640)', async () => {
      const fx = await harness.open('visual/hover-content-off-screen-mid-width.html');
      const findings = await createVisualEngine().run(fx.ctx);
      const f = expectFinding(findings, {
        ruleId: 'visual/hover-content-off-screen',
        selector: '#cvc-help',
      });
      expect(f.tier).toBe('likely');
      // It fits at 640 × 400 and in the phone layout at 320 px: only the extra layout cuts it.
      expect(f.evidence.data?.['layoutsCut']).toEqual(['512x320']);
      expect(f.evidence.data).toMatchObject({
        layout: '512x320',
        window: '1024x640',
        content: '#cvc-tip',
      });
      expect(Number(f.evidence.data?.['offScreenPx'])).toBeGreaterThanOrEqual(8);
      expect(f.message).toContain('200% zoom of a 1024 × 640 window');
      expect(findings.map((x) => x.ruleId)).toEqual(['visual/hover-content-off-screen']);
      expect(fx.page.viewportSize()).toEqual({ width: 1280, height: 800 });
      await fx.close();
    });

    it('opens the content again in the zoomed layouts only within the trigger cap', async () => {
      const findings = await scan('visual/hover-content-off-screen.html', { maxHoverTriggers: 0 });
      expectNoFinding(findings, { ruleId: 'visual/hover-content-off-screen' });
    });

    // #211 item 5: a CSS fly-out menu.
    it('finds a CSS fly-out menu that covers the page, ignores Escape and has a gap', async () => {
      const findings = await scan('visual/hover-content-flyout-nav.html');
      expect(
        expectFinding(findings, {
          ruleId: 'visual/hover-content-not-dismissible',
          selector: '#nav-services',
        }).tier,
      ).toBe('violation');
      expectFinding(findings, {
        ruleId: 'visual/hover-content-not-hoverable',
        selector: '#nav-services',
      });
    });
  });

  describe('pause, stop, hide (2.2.2)', () => {
    const only = { motion: true, ...Object.fromEntries(OTHER_CHECKS.map((k) => [k, false])) };

    it('finds an endless CSS ticker with no pause control (likely)', async () => {
      const findings = await scan('visual/motion-without-pause.html', only);
      const f = expectFinding(findings, {
        ruleId: 'visual/motion-without-pause',
        selector: '#ticker-track',
      });
      expect(f.tier).toBe('likely');
      expect(f.wcag).toEqual(['2.2.2']);
      expect(f.evidence.data).toMatchObject({
        source: 'animation',
        infinite: true,
        pauseControl: null,
        stopsWithReducedMotion: false,
      });
      expect(findings).toHaveLength(1);
    });

    it('asks for review of a carousel that only reduced motion stops', async () => {
      const findings = await scan('visual/motion-without-pause-carousel.html', only);
      const f = expectFinding(findings, {
        ruleId: 'visual/motion-without-pause',
        selector: '#promo-carousel',
      });
      expect(f.tier).toBe('needs-review');
      expect(f.question).toMatch(/pause, stop or hide/);
      expect(f.evidence.data).toMatchObject({ source: 'mutation', stopsWithReducedMotion: true });
      expect(findings).toHaveLength(1);
    });

    it('accepts moving content whose pause buttons really stop it', async () => {
      expect(await scan('visual/motion-without-pause-ok.html', only)).toEqual([]);
    });

    it('accepts an <input type="button"> pause control elsewhere on the page (ACT efbfc7)', async () => {
      expect(await scan('visual/motion-without-pause-page-control-ok.html', only)).toEqual([]);
    });

    it('accepts a setting for how often the content updates, once it measurably slows (ACT efbfc7)', async () => {
      expect(await scan('visual/motion-without-pause-frequency-ok.html', only)).toEqual([]);
    });

    it('accepts a pause button behind a same-page settings disclosure (ACT efbfc7)', async () => {
      expect(await scan('visual/motion-without-pause-settings-ok.html', only)).toEqual([]);
    });

    describe('animated images (#144)', () => {
      const images = {
        motion: false,
        ...Object.fromEntries(OTHER_CHECKS.map((k) => [k, false])),
        animatedImages: true,
      };

      it('finds a GIF that loops forever with no pause control (likely)', async () => {
        const findings = await scan('visual/animated-image-without-pause.html', images);
        const f = expectFinding(findings, {
          ruleId: 'visual/animated-image-without-pause',
          selector: '#sale-animation',
        });
        expect(f.tier).toBe('likely');
        expect(f.wcag).toEqual(['2.2.2']);
        expect(f.evidence.data).toMatchObject({
          format: 'gif',
          frames: 4,
          loopMs: 1600,
          plays: 'forever',
          pauseControl: null,
          stopsWithReducedMotion: false,
        });
        expect(findings).toHaveLength(1);
      });

      it('asks for review when only a reduced-motion <picture> source stops it', async () => {
        const fx = await harness.open('visual/animated-image-without-pause-picture.html', {
          config: { visual: images },
        });
        const findings = await createVisualEngine().run(fx.ctx);
        const f = expectFinding(findings, {
          ruleId: 'visual/animated-image-without-pause',
          selector: '#sale-animation',
        });
        expect(f.tier).toBe('needs-review');
        expect(f.evidence.data).toMatchObject({ stopsWithReducedMotion: true });
        // The page is back on reduced motion afterwards.
        expect(
          await fx.page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches),
        ).toBe(true);
        await fx.close();
      });

      it('accepts a GIF that stops within five seconds and one with a working Pause button', async () => {
        expect(await scan('visual/animated-image-without-pause-ok.html', images)).toEqual([]);
      });
    });

    it('leaves the scanned page alone: no extra pages, reduced motion still emulated', async () => {
      const fx = await harness.open('visual/motion-without-pause.html');
      await createVisualEngine().run(fx.ctx);
      expect(fx.page.context().pages()).toHaveLength(1);
      expect(
        await fx.page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches),
      ).toBe(true);
      await fx.close();
    });
  });

  describe('flash (2.3.1, opt-in)', () => {
    // Only the flash check, to keep these tests to the time the recording takes.
    const flashOnly = {
      flash: true,
      motion: false,
      ...Object.fromEntries(OTHER_CHECKS.map((k) => [k, false])),
    };

    it('is off by default', async () => {
      expectNoFinding(await scan('visual/flash-threshold.html'), {
        ruleId: 'visual/flash-threshold',
      });
    });

    it('finds the grey square flashing four times a second over more than the area limit', async () => {
      const fx = await harness.open('visual/flash-threshold.html', {
        config: { visual: flashOnly },
      });
      const engine = createVisualEngine();
      const findings = await engine.run(fx.ctx);
      const f = expectFinding(findings, {
        ruleId: 'visual/flash-threshold',
        selector: '#sale-banner',
      });
      // It finished: the run may claim the `flash` opt-in family.
      expect(engine.incompleteFamilies?.()).toEqual([]);
      expect(f.tier).toBe('violation');
      expect(f.wcag).toEqual(['2.3.1']);
      expect(f.evidence.data?.flash).toMatchObject({
        kind: 'general',
        reason: 'measured',
        transitionsInOneSecond: 8,
        fps: 30,
        areaLimitPx: 21_824,
      });
      expect(findings).toHaveLength(1);
      // The recording ran on its own page, closed afterwards.
      expect(fx.page.context().pages()).toHaveLength(1);
      await fx.close();
    });

    it('reports the flash family incomplete when the time budget cuts the recording short', async () => {
      // A 10 s recording in engine-visual's minimum budget of 5 s: cut short.
      const fx = await harness.open('visual/flash-threshold.html', {
        config: { timeoutMs: 2_000, visual: { ...flashOnly, flashObserveMs: 10_000 } },
      });
      const engine = createVisualEngine();
      await engine.run(fx.ctx);
      expect(engine.incompleteFamilies?.()).toEqual(['flash']);
      await fx.close();
    });

    it('accepts a slow pulse and a large change of less than 10%', async () => {
      expect(await scan('visual/flash-threshold-ok.html', flashOnly)).toEqual([]);
      expect(await scan('wcag/2-3-1-three-flashes-ok.html', flashOnly)).toEqual([]);
    });

    it('accepts moving content: a scrolling ticker and a carousel', async () => {
      expect(await scan('visual/motion-without-pause.html', flashOnly)).toEqual([]);
      expect(await scan('visual/motion-without-pause-carousel.html', flashOnly)).toEqual([]);
    });

    it('records nothing on a page where nothing moves', async () => {
      expect(await scan('visual/ok.html', flashOnly)).toEqual([]);
    });
  });

  describe('orientation (1.3.4)', () => {
    it('finds content hidden behind a rotate message in portrait and restores the viewport', async () => {
      const fx = await harness.open('visual/orientation-locked.html');
      const findings = await createVisualEngine().run(fx.ctx);
      const f = expectFinding(findings, {
        ruleId: 'visual/orientation-locked',
        selector: '#rotate-message',
      });
      expect(f.tier).toBe('violation');
      expect(f.wcag).toEqual(['1.3.4']);
      expect(f.evidence.data).toMatchObject({
        kind: 'hidden-behind-message',
        lockedTo: 'landscape',
        portrait: '375x812',
      });
      expect(findings.map((x) => x.ruleId)).toEqual(['visual/orientation-locked']);
      expect(fx.page.viewportSize()).toEqual({ width: 1280, height: 800 });
      await fx.close();
    });
  });

  it('can turn checks off', async () => {
    expect(await scan('visual/target-size.html', { targetSize: false })).toEqual([]);
  });

  it('is deterministic: two runs give identical findings', async () => {
    const page = 'visual/contrast-over-image.html';
    const strip = (fs: Finding[]) =>
      fs.map((f) => ({ ...f, evidence: { ...f.evidence, screenshot: undefined } }));
    expect(strip(await scan(page))).toEqual(strip(await scan(page)));
  });
});
