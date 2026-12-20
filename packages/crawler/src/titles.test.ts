import type { Page } from '@clear-a11y/browser';
import {
  isSameView,
  mayBeUnsettled,
  titleLoadOf,
  TitleRecorder,
  toTitleSnapshot,
  type TitleSnapshot,
} from './titles.js';

const snap = (o: Partial<TitleSnapshot> = {}): TitleSnapshot => ({
  url: 'https://shop.test/orders',
  title: 'Orders – Shop',
  heading: 'Orders',
  documentId: '1000',
  ...o,
});

const page = {} as Page;

/** A recorder over a queue of reads; each `record` call takes reads from the front. */
const recorder = (reads: (TitleSnapshot | Error)[], settleMs = 300) => {
  const sleep = vi.fn(async () => undefined);
  const rec = new TitleRecorder({
    read: async () => {
      const next = reads.shift();
      if (!next) throw new Error('no more reads');
      if (next instanceof Error) throw next;
      return next;
    },
    settleMs,
    sleep,
  });
  return { rec, sleep };
};

describe('toTitleSnapshot', () => {
  it('hashes the text and keeps no page text', () => {
    const s = toTitleSnapshot({
      url: 'https://a.test/',
      title: 'Home',
      heading: 'Welcome',
      text: 'secret account number 1234',
      documentId: '1',
    });
    expect(s.contentKey).toMatch(/^[0-9a-f]{16}$/);
    expect(JSON.stringify(s)).not.toContain('secret');
  });

  it('leaves out an empty heading and text', () => {
    const s = toTitleSnapshot({ url: 'u', title: '', text: '', documentId: '1' });
    expect(s).toEqual({ url: 'u', title: '', documentId: '1' });
  });
});

describe('titleLoadOf', () => {
  it('is a document load for the first view and a new document', () => {
    expect(titleLoadOf(undefined, snap())).toBe('document');
    expect(titleLoadOf(snap(), snap({ documentId: '2000' }))).toBe('document');
  });

  it('is a same-document view when the document stayed', () => {
    expect(titleLoadOf(snap(), snap({ url: 'https://shop.test/settings' }))).toBe('same-document');
  });
});

describe('mayBeUnsettled', () => {
  it('waits after a client-side route change that kept the title', () => {
    expect(mayBeUnsettled(snap(), snap({ url: 'https://shop.test/settings' }))).toBe(true);
  });

  it('does not wait for a new document, the same address or a new title', () => {
    const settings = 'https://shop.test/settings';
    expect(mayBeUnsettled(undefined, snap())).toBe(false);
    expect(mayBeUnsettled(snap(), snap({ url: settings, documentId: '2' }))).toBe(false);
    expect(mayBeUnsettled(snap(), snap())).toBe(false);
    expect(mayBeUnsettled(snap(), snap({ url: settings, title: 'Settings – Shop' }))).toBe(false);
  });
});

describe('isSameView', () => {
  it('is the same view only for the same document, address, title, heading and state', () => {
    const step = {
      url: snap().url,
      title: snap().title,
      heading: 'Orders',
      load: 'document' as const,
      state: 'default',
      viewport: 'desktop',
    };
    expect(isSameView(step, snap(), snap(), 'default')).toBe(true);
    expect(isSameView(step, snap(), snap(), 'cart-open')).toBe(false);
    expect(isSameView(step, snap(), snap({ heading: 'Order 1042' }), 'default')).toBe(false);
    expect(isSameView(step, snap(), snap({ documentId: '2' }), 'default')).toBe(false);
    expect(isSameView(undefined, undefined, snap(), 'default')).toBe(false);
  });
});

describe('TitleRecorder', () => {
  it('records each view with how it was reached', async () => {
    const { rec } = recorder([
      snap(),
      snap({ url: 'https://shop.test/settings', title: 'Settings – Shop', heading: 'Settings' }),
      snap({ url: 'https://shop.test/help', title: 'Help – Shop', documentId: '2000' }),
    ]);
    await rec.record(page, { viewport: 'desktop' });
    await rec.record(page, { viewport: 'desktop', state: 'menu-open' });
    await rec.record(page, { viewport: 'desktop' });
    expect(rec.steps().map((s) => [s.url, s.load, s.state])).toEqual([
      ['https://shop.test/orders', 'document', 'default'],
      ['https://shop.test/settings', 'same-document', 'menu-open'],
      ['https://shop.test/help', 'document', 'default'],
    ]);
  });

  it('waits for an app that sets the title after the route renders', async () => {
    const settings = { url: 'https://shop.test/settings', heading: 'Settings' };
    const { rec, sleep } = recorder([
      snap(),
      snap(settings),
      snap(settings),
      snap({ ...settings, title: 'Settings – Shop' }),
    ]);
    await rec.record(page, { viewport: 'desktop' });
    const step = await rec.record(page, { viewport: 'desktop' });
    expect(step?.title).toBe('Settings – Shop');
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('records a title that never changes after waiting at most settleMs', async () => {
    const settings = snap({ url: 'https://shop.test/settings', heading: 'Settings' });
    const { rec, sleep } = recorder([snap(), ...Array.from({ length: 10 }, () => settings)], 300);
    await rec.record(page, { viewport: 'desktop' });
    const step = await rec.record(page, { viewport: 'desktop' });
    expect(step).toMatchObject({ title: 'Orders – Shop', load: 'same-document' });
    expect(sleep).toHaveBeenCalledTimes(3);
  });

  it('skips a view read twice in a row', async () => {
    const { rec } = recorder([snap(), snap()]);
    expect(await rec.record(page, { viewport: 'desktop' })).toBeDefined();
    expect(await rec.record(page, { viewport: 'desktop' })).toBeUndefined();
    expect(rec.steps()).toHaveLength(1);
  });

  it('records nothing when the read fails or the caller moved on', async () => {
    const { rec } = recorder([new Error('Execution context was destroyed'), snap()]);
    expect(await rec.record(page, { viewport: 'desktop' })).toBeUndefined();
    expect(await rec.record(page, { viewport: 'desktop', isCurrent: () => false })).toBeUndefined();
    expect(rec.steps()).toEqual([]);
  });

  it('keeps at most maxSteps steps', async () => {
    let n = 0;
    const rec = new TitleRecorder({
      read: async () => snap({ documentId: String(n++) }),
      maxSteps: 2,
    });
    for (let i = 0; i < 4; i++) await rec.record(page, { viewport: 'desktop' });
    expect(rec.steps()).toHaveLength(2);
  });
});
