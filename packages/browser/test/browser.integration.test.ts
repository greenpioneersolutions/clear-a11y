import { fileURLToPath } from 'node:url';
import { resolveConfig } from '@clear-a11y/core';
import {
  captureElement,
  createPageContext,
  ensureHelpers,
  getCdpSession,
  gotoAndSettle,
  launchBrowser,
  memoryArtifactSink,
  renderedLabelText,
  startStaticServer,
} from '../src/index.js';

const siteDir = fileURLToPath(new URL('../../../fixtures/site', import.meta.url));

describe('browser (integration)', () => {
  it('opens a fixture, installs helpers and captures evidence', async () => {
    const server = await startStaticServer({ root: siteDir });
    const session = await launchBrowser();
    try {
      const { page, close } = await session.newPage({ name: 'desktop', width: 1280, height: 800 });
      await gotoAndSettle(page, server.url('keyboard/focus-order-backward.html'));
      await ensureHelpers(page);
      const result = await page.evaluate(() => {
        const h = window.__clearA11y!;
        const country = document.querySelector('#country')!;
        const label = document.querySelector('label')!;
        return {
          id: h.selector(country),
          label: h.selector(label),
          focusable: h.isFocusable(country),
          labelFocusable: h.isFocusable(label),
        };
      });
      expect(result.id).toBe('#country');
      expect(result.label).toBe('#first-name-field > label');
      expect(result.focusable).toBe(true);
      expect(result.labelFocusable).toBe(false);

      const artifacts = memoryArtifactSink();
      const ctx = createPageContext({
        page,
        url: page.url(),
        viewport: { name: 'desktop', width: 1280, height: 800 },
        config: resolveConfig(),
        artifacts,
      });
      expect(await captureElement(ctx, '#country', 'country')).toBe('memory:country.png');
      expect(await captureElement(ctx, '#does-not-exist', 'missing')).toBeUndefined();
      await close();
    } finally {
      await session.close();
      await server.close();
    }
  });
});

describe('shadow DOM helpers (integration)', () => {
  it('names elements uniquely across shadow roots and finds them again', async () => {
    const server = await startStaticServer({ root: siteDir });
    const session = await launchBrowser();
    try {
      const { page, close } = await session.newPage({ name: 'desktop', width: 1280, height: 800 });
      await gotoAndSettle(page, server.url('keyboard/shadow-dom-components-ok.html'));
      await ensureHelpers(page);
      const result = await page.evaluate(() => {
        const h = window.__clearA11y!;
        const buttons = Array.from(document.querySelectorAll('qty-stepper')).flatMap((host) =>
          Array.from(host.shadowRoot!.querySelectorAll('button')),
        );
        const deep = buttons.map((b) => h.deepSelector(b));
        const last = buttons[3]!;
        last.focus();
        return {
          shallow: buttons.map((b) => h.selector(b)),
          deep,
          roundTrip: deep.map((s, i) => h.query(s) === buttons[i]),
          light: h.deepSelector(document.querySelector('#checkout')!),
          active: h.deepActive() === last,
          missing: h.query('body > main >>> button'),
          invalid: h.query('###'),
        };
      });
      // The bug (#82): the plain selector is the same for every button.
      expect(new Set(result.shallow)).toEqual(new Set(['button']));
      expect(result.deep).toEqual([
        'body > main > ul > li:nth-of-type(1) > qty-stepper >>> button:nth-of-type(1)',
        'body > main > ul > li:nth-of-type(1) > qty-stepper >>> button:nth-of-type(2)',
        'body > main > ul > li:nth-of-type(2) > qty-stepper >>> button:nth-of-type(1)',
        'body > main > ul > li:nth-of-type(2) > qty-stepper >>> button:nth-of-type(2)',
      ]);
      expect(result.roundTrip).toEqual([true, true, true, true]);
      expect(result.light).toBe('#checkout');
      expect(result.active).toBe(true);
      expect(result.missing).toBeNull();
      expect(result.invalid).toBeNull();

      const ctx = createPageContext({
        page,
        url: page.url(),
        viewport: { name: 'desktop', width: 1280, height: 800 },
        config: resolveConfig(),
        artifacts: memoryArtifactSink(),
      });
      expect(await captureElement(ctx, result.deep[3]!, 'shadow-button')).toBe(
        'memory:shadow-button.png',
      );
      await close();
    } finally {
      await session.close();
      await server.close();
    }
  });
});

describe('labelPieces (integration)', () => {
  it('reads the label people see: clipped text out, icon-font words out, CSS text in, skip links read as shown (#205)', async () => {
    const server = await startStaticServer({ root: siteDir });
    const session = await launchBrowser();
    try {
      const { page, close } = await session.newPage({ name: 'desktop', width: 1280, height: 800 });
      await gotoAndSettle(page, server.url('at/label-in-name-rendered-ok.html'));
      await ensureHelpers(page);
      const read = async (sel: string, options?: { whenShown?: boolean }) =>
        renderedLabelText(
          await page.evaluate(
            ([s, o]) => window.__clearA11y!.labelPieces(document.querySelector(s)!, o),
            [sel, options ?? {}] as const,
          ),
        );
      expect(await read('#price-list')).toBe('Download price list');
      expect(await read('#filters')).toBe('');
      expect(await read('#price-filter')).toBe('Filter by price (EUR)');
      expect(await read('#delivery')).toBe('Read more');
      // A control hidden as a whole until it takes focus reads as the text it then shows; a
      // control's own clip does not hide its label, but a <label>-style read keeps it hidden.
      expect(await read('#skip', { whenShown: true })).toBe('Skip to content');
      expect(await read('#skip')).toBe('');
      await gotoAndSettle(page, server.url('at/label-in-name-css.html'));
      await ensureHelpers(page);
      expect(await read('#subscribe')).toBe('Subscribe');
      await gotoAndSettle(page, server.url('voice/no-visible-label-ok.html'));
      await ensureHelpers(page);
      expect(await read('#skip', { whenShown: true })).toBe('Skip to the product');
      expect(await read('#skip')).toBe('');
      await close();
    } finally {
      await session.close();
      await server.close();
    }
  });
});

describe('user-agent shadow roots (integration)', () => {
  it("tells the browser's own shadow parts from the page's elements (#93)", async () => {
    const server = await startStaticServer({ root: siteDir });
    const session = await launchBrowser();
    try {
      const { page, close } = await session.newPage({ name: 'desktop', width: 1280, height: 800 });
      await gotoAndSettle(page, server.url('keyboard/shadow-dom-components-ok.html'));
      await ensureHelpers(page);
      // A date input (its fields live in a user-agent shadow root) and a closed author shadow root.
      await page.evaluate(() => {
        const input = document.createElement('input');
        input.type = 'datetime-local';
        input.id = 'when';
        document.body.append(input);
        const host = document.createElement('div');
        const inner = document.createElement('button');
        host.attachShadow({ mode: 'closed' }).append(inner);
        document.body.append(host);
        (window as unknown as { closedInner: Element }).closedInner = inner;
      });
      const inPage = await page.evaluate(() => {
        const h = window.__clearA11y!;
        const openInner = document
          .querySelector('qty-stepper')!
          .shadowRoot!.querySelector('button')!;
        return {
          light: h.inUserAgentShadow(document.querySelector('#when')!),
          open: h.inUserAgentShadow(openInner),
          closed: h.inUserAgentShadow((window as unknown as { closedInner: Element }).closedInner),
        };
      });
      expect(inPage).toEqual({ light: false, open: false, closed: false });

      // Page scripts can't reach a user-agent shadow root; the engines reach its parts over CDP.
      const cdp = await getCdpSession(page);
      const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
      type DomNode = {
        nodeType: number;
        nodeName: string;
        attributes?: string[];
        shadowRootType?: string;
        children?: DomNode[];
        shadowRoots?: DomNode[];
        backendNodeId: number;
      };
      const parts: number[] = [];
      const walk = (n: DomNode, inUa: boolean): void => {
        if (inUa && n.nodeType === 1) parts.push(n.backendNodeId);
        for (const c of n.children ?? []) walk(c, inUa);
        for (const r of n.shadowRoots ?? []) walk(r, inUa || r.shadowRootType === 'user-agent');
      };
      walk(root as unknown as DomNode, false);
      expect(parts.length).toBeGreaterThan(0);
      for (const backendNodeId of parts) {
        const { object } = await cdp.send('DOM.resolveNode', { backendNodeId });
        const { result } = await cdp.send('Runtime.callFunctionOn', {
          objectId: object.objectId!,
          functionDeclaration: 'function () { return window.__clearA11y.inUserAgentShadow(this); }',
          returnByValue: true,
        });
        expect(result.value).toBe(true);
      }
      await close();
    } finally {
      await session.close();
      await server.close();
    }
  });
});

describe('gotoAndSettle (integration)', () => {
  it('really reloads when only the fragment is the same', async () => {
    const server = await startStaticServer({ root: siteDir });
    const session = await launchBrowser();
    try {
      const { page, close } = await session.newPage({ name: 'desktop', width: 1280, height: 800 });
      const url = server.url('blank.html') + '#/view';
      await gotoAndSettle(page, url);
      await page.evaluate(() => (document.body.dataset['leftover'] = 'yes'));
      await gotoAndSettle(page, url);
      expect(await page.evaluate(() => document.body.dataset['leftover'] ?? 'fresh')).toBe('fresh');
      expect(page.url()).toBe(url);
      await close();
    } finally {
      await session.close();
      await server.close();
    }
  });
});
