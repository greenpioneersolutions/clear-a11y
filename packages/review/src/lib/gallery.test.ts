import { instanceKey, type Finding } from '@clear-a11y/core';
import { IMAGE_OF_TEXT_QUESTION } from '@clear-a11y/engine-at/images-of-text';
import { describe, expect, it } from 'vitest';
import { sessionCalibration } from './calibration.js';
import {
  applyGalleryAnswer,
  GALLERY_QUESTION,
  galleryCaption,
  galleryImages,
  galleryKey,
  isGalleryKey,
  pageGalleries,
  skipGallery,
} from './gallery.js';
import { decideItem } from './groups.js';
import { overlayGallery, toOverlayItem } from './live.js';
import { buildQueue, reviewGalleries, reviewGroups } from './queue.js';
import { buildSteps, nextStep } from './sample.js';
import { ReviewSessionSchema, type ReviewSession } from './schema.js';
import { applyVerdict, createSession, sessionStats } from './session.js';
import { finding, scanResult } from '../../test/data.js';

const NOW = new Date('2027-01-01T10:00:00.000Z');
const page = (n: number) => `http://127.0.0.1:4173/p${n}.html`;

/** An at/image-of-text finding as engine-at writes it. */
const image = (url: string, selector: string, shows: string, html = `<img id="${selector}">`) =>
  finding({
    ruleId: 'at/image-of-text',
    wcag: ['1.4.5'],
    tier: 'needs-review',
    engine: 'engine-at',
    url,
    selector,
    evidence: { html },
    message: 'This image may show words.',
    question: `${shows} ${IMAGE_OF_TEXT_QUESTION}`,
  });

const other = (url: string) =>
  finding({ ruleId: 'static/button-name', wcag: ['4.1.2'], url, selector: '#cart' });

const sessionOf = (findings: Finding[]): ReviewSession =>
  createSession({
    result: scanResult(findings),
    reportPath: 'report.json',
    tester: 'Sam Tester',
    now: NOW,
    id: 'gallery-session',
  });

/** The n-th item (throws instead of a non-null assertion). */
const at = <T>(list: readonly T[], n: number): T => {
  const v = list[n];
  if (v === undefined) throw new Error(`no item ${n}`);
  return v;
};

/** Three images on page 1, a site banner on pages 1 and 2, and another finding on page 1. */
const site = () => {
  const nav = image(page(1), '#nav-jackets', 'This image is all there is of a link.');
  const btn = image(page(1), '#buy', 'This image is all there is of a button.');
  const banner1 = image(
    page(1),
    '#banner',
    'This image draws the words "Summer sale".',
    '<img class="banner" src="/sale.svg">',
  );
  const banner2 = image(
    page(2),
    '#banner',
    'This image draws the words "Summer sale".',
    '<img class="banner" src="/sale.svg">',
  );
  const cart = other(page(1));
  return { nav, btn, banner1, banner2, cart, all: [nav, btn, banner1, cart, banner2] };
};

describe('page galleries', () => {
  it('puts each page view’s images of text in one gallery, in review order', () => {
    const { nav, btn, banner1, banner2, cart } = site();
    const galleries = pageGalleries([nav, cart, btn, banner1, banner2]);
    expect(galleries).toHaveLength(2);
    expect(at(galleries, 0).findings.map((f) => f.id)).toEqual([nav.id, btn.id, banner1.id]);
    expect(at(galleries, 0).key).toBe(galleryKey(nav));
    expect(at(galleries, 1).findings.map((f) => f.id)).toEqual([banner2.id]);
    expect(isGalleryKey(at(galleries, 0).key)).toBe(true);
    expect(isGalleryKey(instanceKey(nav))).toBe(false);
  });

  it('keeps states and viewports apart', () => {
    const a = image(page(1), '#a', 'x.');
    const b = image(page(1), '#b', 'x.');
    const inMenu: Finding = { ...b, page: { ...b.page, state: 'menu:open#nav' } };
    const mobile: Finding = { ...b, id: `${b.id}-m`, page: { ...b.page, viewport: 'mobile' } };
    expect(pageGalleries([a, b])).toHaveLength(1);
    expect(pageGalleries([a, inMenu, mobile])).toHaveLength(3);
  });

  it('describes each image by what the engine read, without the shared question', () => {
    const f = image(page(1), '#a', 'This image draws the words "Sale".');
    expect(galleryCaption(f)).toBe('This image draws the words "Sale".');
    expect(galleryCaption({ message: 'A canvas.', question: 'Something else?' })).toBe('A canvas.');
    expect(galleryCaption({ message: 'x'.repeat(1000) }).length).toBeLessThanOrEqual(240);
  });

  it('asks one question that ends with its question mark', () => {
    expect(GALLERY_QUESTION.endsWith('?')).toBe(true);
    expect(GALLERY_QUESTION).toMatch(/^Logos, brand names/);
  });
});

describe('the queue shows one gallery per page', () => {
  it('queues the first image with the gallery and hides the others', () => {
    const { nav, btn, banner1, banner2, cart, all } = site();
    const q = buildQueue(sessionOf(all));
    const ids = q.map((i) => i.finding.id);
    expect(ids).toEqual(expect.arrayContaining([nav.id, cart.id, banner2.id]));
    expect(ids).not.toContain(btn.id);
    expect(ids).not.toContain(banner1.id);
    const first = q.find((i) => i.finding.id === nav.id);
    expect(first?.gallery?.findings.map((f) => f.id)).toEqual([nav.id, btn.id, banner1.id]);
    // The banner on two pages is not an instance group: each page's gallery asks it.
    expect(first?.group).toBeUndefined();
    expect(reviewGroups(sessionOf(all))).toHaveLength(0);
  });

  it('with groups off, or galleries off, asks each image on its own', () => {
    const { all, banner1, banner2 } = site();
    const s = sessionOf(all);
    expect(buildQueue(s, { groups: false }).some((i) => i.gallery)).toBe(false);
    expect(buildQueue(s, { groups: false })).toHaveLength(all.length);
    const noGalleries = buildQueue(s, { galleries: false });
    expect(noGalleries.some((i) => i.gallery)).toBe(false);
    // The banner repeated on two pages is then an instance group again (#177).
    const rep = noGalleries.find((i) => i.finding.id === banner1.id);
    expect(rep?.group).toMatchObject({ instances: 2, role: 'representative' });
    expect(noGalleries.map((i) => i.finding.id)).not.toContain(banner2.id);
  });

  it('counts a gallery as decided only when every image has a verdict', () => {
    const { nav, btn, all } = site();
    let s = sessionOf(all);
    s = applyVerdict(s, { findingId: nav.id, verdict: 'confirmed', now: NOW });
    expect(buildQueue(s).find((i) => i.finding.id === nav.id)?.verdict).toBeUndefined();
    const g = at(reviewGalleries(s), 0);
    s = applyGalleryAnswer(s, g, { marked: [btn.id], now: NOW }).session;
    expect(buildQueue(s).find((i) => i.finding.id === nav.id)?.verdict).toBeDefined();
  });
});

describe('gallery answers', () => {
  it('gives every image its own verdict pointing to the gallery', () => {
    const { nav, btn, banner1, all } = site();
    const s = sessionOf(all);
    const g = at(reviewGalleries(s), 0);
    const { session, notice } = applyGalleryAnswer(s, g, {
      marked: [nav.id, banner1.id],
      note: 'The banner and the nav are pictures of words.',
      timeSpentMs: 9000,
      now: NOW,
    });
    expect(session.verdicts[nav.id]).toMatchObject({
      verdict: 'confirmed',
      group: { key: g.key, applied: false },
      timeSpentMs: 9000,
      note: 'The banner and the nav are pictures of words.',
    });
    expect(session.verdicts[btn.id]).toMatchObject({ verdict: 'rejected', timeSpentMs: 0 });
    expect(session.verdicts[banner1.id]?.verdict).toBe('confirmed');
    expect(notice).toMatch(/^Saved: 2 of 3 images marked/);
    // Findings are never changed or removed, and the session still parses.
    expect(session.findings).toEqual(s.findings);
    expect(() => ReviewSessionSchema.parse(session)).not.toThrow();
    // Calibration and counts stay per finding: the three images, and the banner's copy on page 2.
    expect(sessionCalibration(session, '0.1.0', NOW).answers).toHaveLength(4);
    expect(sessionStats(session)).toMatchObject({ confirmed: 3, rejected: 1, groupApplied: 1 });
  });

  it('ignores ids that are not in the gallery', () => {
    const { nav, cart, banner2, all } = site();
    const s = sessionOf(all);
    const g = at(reviewGalleries(s), 0);
    const { session } = applyGalleryAnswer(s, g, { marked: [cart.id, 'forged'], now: NOW });
    expect(session.verdicts[nav.id]?.verdict).toBe('rejected');
    expect(session.verdicts[cart.id]).toBeUndefined();
    expect(session.verdicts[banner2.id]?.verdict).toBe('rejected'); // copied: same image
  });

  it('copies the answer to the same image on other pages, so a site banner is answered once', () => {
    const { banner1, banner2, all } = site();
    const s = sessionOf(all);
    const g1 = at(reviewGalleries(s), 0);
    const g2 = at(reviewGalleries(s), 1);
    const { session, notice } = applyGalleryAnswer(s, g1, { marked: [banner1.id], now: NOW });
    expect(session.verdicts[banner2.id]).toMatchObject({
      verdict: 'confirmed',
      group: { key: g1.key, applied: true },
      timeSpentMs: 0,
    });
    expect(notice).toMatch(/same image on 1 other page got your answer/);
    // Page 2's gallery holds only the banner, now answered: it is not asked again.
    const q = buildQueue(session);
    expect(q.find((i) => i.finding.id === banner2.id)?.verdict).toBeDefined();
    // Its gallery says where the answer came from.
    const imgs = galleryImages(g2, session);
    expect(at(imgs, 0)).toMatchObject({ marked: true });
    expect(at(imgs, 0).answered).toMatch(/same image on http:\/\/127\.0\.0\.1:4173\/p1\.html/);
  });

  it('never replaces a verdict the image already has, and re-saving replaces its copies', () => {
    const { banner1, banner2, all } = site();
    let s = sessionOf(all);
    const g1 = at(reviewGalleries(s), 0);
    s = applyGalleryAnswer(s, g1, { marked: [banner1.id], now: NOW }).session;
    s = applyGalleryAnswer(s, g1, { marked: [], now: NOW }).session;
    expect(s.verdicts[banner2.id]).toMatchObject({ verdict: 'rejected', group: { applied: true } });

    let t = sessionOf(all);
    t = applyVerdict(t, { findingId: banner2.id, verdict: 'confirmed', now: NOW });
    t = applyGalleryAnswer(t, g1, { marked: [], now: NOW }).session;
    expect(t.verdicts[banner2.id]).toMatchObject({ verdict: 'confirmed' });
    expect(t.verdicts[banner2.id]?.group).toBeUndefined();
  });

  it('answering on the other page takes over the copied verdict', () => {
    const { banner1, banner2, all } = site();
    let s = sessionOf(all);
    const g1 = at(reviewGalleries(s), 0);
    const g2 = at(reviewGalleries(s), 1);
    s = applyGalleryAnswer(s, g1, { marked: [banner1.id], now: NOW }).session;
    s = applyGalleryAnswer(s, g2, { marked: [], now: NOW }).session;
    expect(s.verdicts[banner2.id]).toMatchObject({
      verdict: 'rejected',
      group: { key: g2.key, applied: false },
    });
    // Saving page 1 again doesn't touch page 2's own answer.
    s = applyGalleryAnswer(s, g1, { marked: [banner1.id], now: NOW }).session;
    expect(s.verdicts[banner2.id]?.verdict).toBe('rejected');
  });
});

describe('skipping a gallery', () => {
  it('marks its own images skipped and withdraws its copies, never spreading the skip', () => {
    const { nav, btn, banner1, banner2, all } = site();
    let s = sessionOf(all);
    const g1 = at(reviewGalleries(s), 0);
    s = applyGalleryAnswer(s, g1, { marked: [banner1.id], now: NOW }).session;
    const { session, notice } = skipGallery(s, g1, { timeSpentMs: 2000, now: NOW });
    expect(notice).toBe('Gallery skipped.');
    for (const f of [nav, btn, banner1]) expect(session.verdicts[f.id]?.verdict).toBe('skipped');
    expect(session.verdicts[banner2.id]).toBeUndefined();
  });

  it('keeps an answer given in another page’s gallery', () => {
    const shared = '<img class="banner" src="/sale.svg">';
    const a1 = image(page(1), '#banner', 'Sale.', shared);
    const a2 = image(page(2), '#banner', 'Sale.', shared);
    const b2 = image(page(2), '#heading', 'Heading.');
    let s = sessionOf([a1, a2, b2]);
    const g1 = at(reviewGalleries(s), 0);
    const g2 = at(reviewGalleries(s), 1);
    s = applyGalleryAnswer(s, g1, { marked: [a1.id], now: NOW }).session;
    s = skipGallery(s, g2, { now: NOW }).session;
    expect(s.verdicts[a2.id]).toMatchObject({ verdict: 'confirmed', group: { applied: true } });
    expect(s.verdicts[b2.id]?.verdict).toBe('skipped');
  });

  it('is what Skip on a gallery item does through decideItem', () => {
    const { nav, btn, all } = site();
    const s = sessionOf(all);
    const { session } = decideItem(s, { findingId: nav.id, verdict: 'skipped', now: NOW });
    expect(session.verdicts[btn.id]?.verdict).toBe('skipped');
    // Agree on one image (a client without galleries) speaks for that image only.
    const one = decideItem(s, { findingId: nav.id, verdict: 'confirmed', now: NOW }).session;
    expect(one.verdicts[nav.id]?.verdict).toBe('confirmed');
    expect(one.verdicts[btn.id]).toBeUndefined();
  });
});

describe('the gallery in the overlay', () => {
  it('asks the gallery question with each image, its answer so far and its crop', () => {
    const { nav, btn, all } = site();
    let s = sessionOf(all);
    s = applyVerdict(s, { findingId: btn.id, verdict: 'confirmed', now: NOW });
    const item = at(
      buildQueue(s).filter((i) => i.gallery),
      0,
    );
    const crop = 'data:image/png;base64,iVBORw0KGgo=';
    const gallery = overlayGallery(s, item, new Map([[nav.target.selector, crop]]));
    expect(gallery?.question).toBe(GALLERY_QUESTION);
    expect(gallery?.images.map((i) => i.n)).toEqual([1, 2, 3]);
    expect(at(gallery?.images ?? [], 0)).toMatchObject({ findingId: nav.id, crop, marked: false });
    expect(at(gallery?.images ?? [], 1)).toMatchObject({ marked: true });
    expect(at(gallery?.images ?? [], 1).answered).toMatch(/^Answered before/);
    expect(at(gallery?.images ?? [], 1).crop).toBeUndefined();

    const shown = toOverlayItem(item, 1, 3, 3, undefined, gallery ? { gallery } : {});
    expect(shown.question).toBe(GALLERY_QUESTION);
    expect(shown.message).toMatch(/^The scan found 3 images on this page/);
    expect(shown.gallery?.images).toHaveLength(3);
    // Other items never show a gallery.
    const cart = at(
      buildQueue(s).filter((i) => !i.gallery && i.finding.ruleId === 'static/button-name'),
      0,
    );
    expect(overlayGallery(s, cart)).toBeUndefined();
    expect(toOverlayItem(cart, 2, 3, 3, undefined, gallery ? { gallery } : {}).gallery).toBe(
      undefined,
    );
  });

  it('moves on from the gallery after it is answered', () => {
    const { nav, all } = site();
    let s = sessionOf(all);
    const g = at(reviewGalleries(s), 0);
    s = applyGalleryAnswer(s, g, { marked: [], now: NOW }).session;
    const steps = buildSteps(s, buildQueue(s));
    const after = nextStep(steps, nav.id);
    expect(after).not.toBe(-1);
    expect(at(steps, after).id).not.toBe(nav.id);
  });
});
