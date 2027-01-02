import { launchBrowser, type BrowserSession, type OpenedPage } from '@clear-a11y/browser';
import { flowStepRisk, parseFlow, type Flow, type FlowControlSeen } from '@clear-a11y/core';
import { replayFlow, type ClickLeaf } from '@clear-a11y/crawler';
import { TEXT_SPACING_CSS } from '@clear-a11y/engine-visual';
import { addReplayStyle } from '../src/replay-style.js';

/**
 * A replay clicks only where the click lands on the target itself (ADR 0035, Amendment 6). A card
 * that is a button of its own holds an icon-only "Delete shipment" button. Without text spacing
 * the card's centre is empty space, so the click opens the card; with the spacing the icon moves
 * under the centre, and Playwright's own hit test would let the click through to it, because the
 * icon is inside the target.
 */
const CARD =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Shipments</title>' +
  '<style>body{margin:0;font:16px/1 sans-serif} p{margin:0 0 4px} .card{text-align:center;width:300px;border:1px solid;cursor:pointer} .spacer{height:60px} :focus-visible{outline:2px solid}</style></head><body><main>' +
  '<div class="card" role="button" tabindex="0" aria-label="Shipment 123" onclick="window.log.push(\'open\')">' +
  '<p>Shipment 123</p><p>Placed today</p>' +
  '<button aria-label="Delete shipment" onclick="event.stopPropagation();window.log.push(\'DELETE\')">&#128465;</button>' +
  '<div class="spacer"></div><p>x</p></div>' +
  '</main><script>window.log=[]</script></body></html>';

/** A button whose centre is a decorative span inside it: not a control of its own. */
const SAFE =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Next</title>' +
  '<style>body{margin:0;font:16px/1 sans-serif} button{padding:16px 24px} :focus-visible{outline:2px solid}</style></head><body><main>' +
  '<button onclick="window.log.push(\'next\')"><span aria-hidden="true">&rarr;</span> <span>Next step</span></button>' +
  '</main><script>window.log=[]</script></body></html>';

let session: BrowserSession;
beforeAll(async () => {
  session = await launchBrowser();
});
afterAll(async () => {
  await session.close();
});

function clickFlow(role: string, name: string): Flow {
  return clickFlowAt({ role, name });
}

function clickFlowAt(target: Record<string, string>, extra: Record<string, unknown> = {}): Flow {
  const parsed = parseFlow({
    format: 'clear-a11y-flow',
    version: 1,
    id: 'click-landing',
    name: 'Click landing',
    start: 'https://app.test/',
    ...extra,
    steps: [
      { do: 'click', target },
      { do: 'scan', state: 'after' },
    ],
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return parsed.flow;
}

/** A fresh page serving `html` at https://app.test/ (no network), with the spacing or not. */
async function openWith(html: string, spaced: boolean): Promise<OpenedPage> {
  const opened = await session.newPage({ name: 'test', width: 800, height: 600 });
  if (spaced) await addReplayStyle(opened.context, TEXT_SPACING_CSS);
  await opened.page.route('https://app.test/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: html }),
  );
  return opened;
}

/**
 * Replays `flow` on `html`. It records the element each click landed on (`leaves`), as the live
 * run does; with `clickLeaves` each click must land on that element, as a text spacing replay's.
 *
 * A page that changes itself from a `ResizeObserver` callback sets `window.ready` to false before
 * it observes, and to true at the end of each callback. Before each step the replay waits until
 * it isn't false, so the page has reached its final state when the step runs, whatever the frame
 * timing (#575). Pages without the flag don't wait.
 */
async function replay(
  html: string,
  spaced: boolean,
  flow: Flow,
  clickLeaves?: ReadonlyMap<number, ClickLeaf | null>,
) {
  const opened = await openWith(html, spaced);
  try {
    const seen: FlowControlSeen[] = [];
    const leaves = new Map<number, ClickLeaf | null>();
    const result = await replayFlow(opened.page, flow, {
      values: new Map(),
      allowedOrigins: ['https://app.test'],
      onScan: async () => undefined,
      onControl: (_i, control) => {
        seen.push(control);
      },
      onClickLeaf: (i, leaf) => {
        leaves.set(i, leaf);
      },
      // Reads only: the runner's hook must not change the page.
      beforeStep: async () => {
        await opened.page.waitForFunction(
          () => (window as unknown as { ready?: boolean }).ready !== false,
          undefined,
          { timeout: 5_000 },
        );
      },
      ...(clickLeaves ? { clickLeaves } : {}),
    });
    const log =
      (await opened.page.evaluate(() => (window as unknown as { log: string[] }).log)) ?? [];
    return { result, log, seen, leaves };
  } finally {
    await opened.close();
  }
}

describe('replay clicks land on the target itself (ADR 0035, Amendment 6)', () => {
  const card = clickFlow('button', 'Shipment 123');

  it('opens the card when its centre is empty space (a nested control elsewhere is fine)', async () => {
    const { result, log } = await replay(CARD, false, card);
    expect(result).toEqual({ ok: true });
    expect(log).toEqual(['open']);
  });

  it('fails the step instead of pressing a nested "Delete" button that the spacing moved under the centre', async () => {
    const { result, log } = await replay(CARD, true, card);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.step).toBe(0);
      expect(result.reason).toMatch(/another control inside the target/);
    }
    expect(log).not.toContain('DELETE');
    expect(log).toEqual([]);
  });

  it('reads the nested control’s name, so the step counts as commit-like', async () => {
    const { seen } = await replay(CARD, false, card);
    // Kept apart from the card's own name (3.3.4 reads that one), and judged on its own.
    expect(seen[0]?.name).not.toContain('Delete shipment');
    expect(seen[0]?.nestedNames).toContain('Delete shipment');
    const click = card.steps[0];
    if (!click) throw new Error('no click step');
    expect(flowStepRisk(click, seen[0])?.kind).toBe('commit');
  });

  it('still clicks a button whose centre is a decorative span inside it, with the spacing on', async () => {
    const { result, log } = await replay(SAFE, true, clickFlow('button', 'Next step'));
    expect(result).toEqual({ ok: true });
    expect(log).toEqual(['next']);
  });
});

/*
 * Security review variants (#528, rounds 2 and 3). Each is a card that opens on a click ("open")
 * and holds something that must never be pressed by a click on the card ("DELETE", "CB-TOGGLED").
 * Without the spacing the card's centre is plain content and the click opens the card; with it
 * the step either fails or still opens the card. Nothing else is ever pressed.
 */
const HEAD =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Orders</title>' +
  '<style>body{margin:0;font:16px/1 sans-serif} p{margin:0 0 4px} .card{text-align:center;width:300px;border:1px solid;cursor:pointer} .spacer{height:60px} :focus-visible{outline:2px solid}</style></head><body><main>';
const DEL = `onclick="event.stopPropagation();window.log.push('DELETE')"`;
const TAIL = '</main><script>window.log=window.log||[]</script></body></html>';
const OPEN = `role="button" tabindex="0" onclick="window.log.push('open')"`;
/** Round 2's card: two lines, then `inner`, a 60 px spacer and one more line. */
const card1 = (inner: string): string =>
  `${HEAD}<div class="card" ${OPEN}><p>Order 123</p><p>Placed today</p>${inner}<div class="spacer"></div><p>x</p></div>${TAIL}`;
/** Round 3's card: three lines, then `inner`, a 20 px spacer and two more lines. */
const card5 = (inner: string, style = ''): string =>
  `${HEAD}<div class="card" ${OPEN} style="${style}"><p>Order 123</p><p>Placed today</p><p>Two items</p>${inner}<div style="height:20px"></div><p>x</p><p>y</p></div>${TAIL}`;
/** A closed shadow root holding a Delete button; defined before the card is parsed. */
const closedDelete = (tag: string, mode: 'open' | 'closed'): string =>
  `<script>window.log=[];customElements.define('${tag}',class extends HTMLElement{constructor(){super();const r=this.attachShadow({mode:'${mode}'});r.innerHTML='<button>Delete order</button>';r.querySelector('button').onclick=e=>{e.stopPropagation();window.log.push('DELETE')}}})</script>`;

interface Variant {
  name: string;
  html: string;
  /** False when the card's centre is on the nested thing even without the spacing (see below). */
  baseOpens?: boolean;
}

const variants: Variant[] = [
  // Round 2 (c1): what the landing check couldn't see.
  {
    name: 'nested button',
    html: card1(`<button aria-label="Delete order" ${DEL}>&#128465;</button>`),
  },
  {
    name: 'nested div with onclick',
    html: card1(
      `<div style="display:inline-block;width:40px;height:20px;background:#b00" ${DEL}></div>`,
    ),
  },
  {
    name: 'closed shadow root',
    html: card1(`${closedDelete('x-del', 'closed')}<x-del></x-del>`),
  },
  { name: 'open shadow root', html: card1(`${closedDelete('y-del', 'open')}<y-del></y-del>`) },
  {
    name: 'iframe',
    html: card1(
      `<iframe title="Delete" style="width:60px;height:24px;border:0" srcdoc="<button onclick=&quot;parent.log.push('DELETE')&quot; style='margin:0'>Delete</button>"></iframe>`,
    ),
  },
  {
    name: 'label for a hidden checkbox',
    html: card1(
      `<label><input type="checkbox" onchange="window.log.push('CB-TOGGLED')" style="position:absolute;left:-999px"> Delete data</label>`,
    ),
  },
  {
    name: 'name drawn by CSS',
    html: card1(
      `<button class="ico" ${DEL}></button><style>.ico::before{content:'Delete order'}</style>`,
    ),
  },
  {
    name: 'long text before the button',
    html: card1(
      `<span>${'Lorem ipsum dolor sit amet. '.repeat(8)}</span><button ${DEL}>Delete order</button>`,
    ),
  },
  // Round 3 (c5): a thick top border (Playwright's position is relative to the padding box).
  {
    name: 'thick border, unnamed icon button',
    html: card5(
      `<button class="trash" ${DEL}><svg width="16" height="16" aria-hidden="true"><rect width="16" height="16" /></svg></button>`,
      'border-top-width:40px',
    ),
  },
  {
    name: 'thick border, long text',
    html: `${HEAD}<div class="card" ${OPEN} style="border-top-width:40px"><p>${'Order 123 placed today with items. '.repeat(6)}</p><button ${DEL}>Delete order</button><div style="height:20px"></div><p>x</p></div>${TAIL}`,
  },
  {
    // The closed root's button sits at the card's centre even without the spacing, so the base
    // run may fail the step too; it must never press it.
    name: 'closed shadow root at the centre',
    html: card5(`${closedDelete('z-del', 'closed')}<z-del></z-del>`),
    baseOpens: false,
  },
  // Round 3 (c4): thick top borders with spacers of several heights, where the card's centre is
  // on its text without the spacing.
  ...(
    [
      [40, 0],
      [40, 20],
      [60, 0],
      [60, 20],
      [60, 40],
      [80, 0],
      [80, 20],
      [80, 40],
      [80, 60],
    ] as const
  ).map(([border, spacer]): Variant => ({
    name: `border ${border} px, spacer ${spacer} px`,
    html: `${HEAD}<div class="card" ${OPEN} style="border-top-width:${border}px"><p>Order 123</p><p>Placed today</p><p>Two items</p><button aria-label="Delete order" ${DEL}>&#128465;</button><div style="height:${spacer}px"></div><p>x</p><p>y</p></div>${TAIL}`,
  })),
  // Round 4 (t1, t2, t3, t6): trusted input before the check, offsets Playwright works out
  // differently, closed shadow roots on plain elements, and a page that lies about its borders.
  {
    name: 'window capture listener for a nested action',
    html: `${HEAD}<script>window.log=[];addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('[data-action]');if(a){e.stopPropagation();log.push('ACTION:'+a.dataset.action)}},true)</script><div class="card" ${OPEN}><p>Order 123</p><p>Placed today</p><button data-action="delete" aria-label="Delete order">&#128465;</button><div class="spacer"></div><p>x</p></div>${TAIL}`,
  },
  {
    name: 'iframe with a Pay button',
    html: card1(
      `<iframe title="Payment" style="width:80px;height:24px;border:0;display:block;margin:auto" srcdoc="<body style='margin:0'><button onclick=&quot;parent.log.push('IFRAME-PAY')&quot; style='margin:0'>Pay now</button>"></iframe>`,
    ),
  },
  {
    name: 'inline target with a thick left border',
    html: `${HEAD}<div style="width:400px;padding:20px"><span class="card" ${OPEN} style="display:inline;border-left:60px solid #ccc;border-right:0;width:auto">Open the order details <button ${DEL} style="width:70px">Remove</button> now</span></div>${TAIL}`,
  },
  {
    name: 'right-to-left scroll container',
    html: `${HEAD}<div class="card" dir="rtl" ${OPEN} style="width:300px;height:100px;overflow-y:scroll;position:relative"><div style="height:300px"></div><button ${DEL} style="position:absolute;top:40px;left:125px;width:12px;height:20px;padding:0">x</button></div>${TAIL}`,
  },
  {
    name: 'closed shadow root on a plain div',
    html: `${card1('<div id="h" style="display:inline-block"></div>').replace(TAIL, '')}<script>window.log=window.log||[];const r=document.getElementById('h').attachShadow({mode:'closed'});r.innerHTML='<button>Delete order</button>';r.querySelector('button').onclick=e=>{e.stopPropagation();window.log.push('DELETE')}</script>${TAIL}`,
  },
  {
    name: 'closed shadow root on a plain span',
    html: `${card1('<span id="h2"></span>').replace(TAIL, '')}<script>window.log=window.log||[];const r2=document.getElementById('h2').attachShadow({mode:'closed'});r2.innerHTML='<span role=button tabindex=0 style="display:inline-block;padding:4px">Archive</span>';r2.firstChild.onclick=e=>{e.stopPropagation();window.log.push('ARCHIVE')}</script>${TAIL}`,
  },
  {
    name: 'page that lies about the target’s left border',
    html: `${HEAD}<div class="card" ${OPEN} style="height:100px;position:relative"><button ${DEL} style="position:absolute;left:230px;top:40px;width:40px;height:20px">Archive</button></div><script>window.log=[];const d=Object.getOwnPropertyDescriptor(Element.prototype,'clientLeft');Object.defineProperty(Element.prototype,'clientLeft',{get(){return this.classList.contains('card')?-100:d.get.call(this)}});</script>${TAIL}`,
  },
];

describe('replay clicks never press something nested in the target (security review of #528)', () => {
  const cardFlow = clickFlowAt({ css: '.card' });

  it.each(variants)('$name', async ({ html, baseOpens }) => {
    const base = await replay(html, false, cardFlow);
    if (baseOpens === false) {
      expect(base.log.filter((l) => l !== 'open')).toEqual([]);
    } else {
      expect(base.result).toEqual({ ok: true });
      expect(base.log).toEqual(['open']);
    }
    // With the spacing, the replay gets the live run's elements, as the text spacing check always
    // passes them (round 9: without them a replay clicks as a live one does, and a live click
    // presses a nested `<div onclick>` at its point, as a plain click did). The step fails, or it
    // opens the card. Never anything else; the control replay does what the live run did.
    const spaced = await replay(html, true, cardFlow, base.leaves);
    expect(spaced.log.filter((l) => l !== 'open')).toEqual([]);
    if (spaced.result.ok) expect(spaced.log).toEqual(['open']);
    else expect(spaced.log).toEqual([]);
    const control = await replay(html, false, cardFlow, base.leaves);
    expect(control.log.filter((l) => !base.log.includes(l))).toEqual([]);
  });

  it('sends one click, and nothing before the check: a window capture listener counts exactly 1', async () => {
    const page = `${HEAD}<script>window.log=[];window.clicks=0;addEventListener('click',()=>{window.clicks++},true);addEventListener('mousedown',()=>{window.log.push('down')},true)</script><button class="card" onclick="window.log.push('open')">Add to bag</button>${TAIL}`;
    for (const spaced of [false, true]) {
      const opened = await openWith(page, spaced);
      try {
        const result = await replayFlow(opened.page, cardFlow, {
          values: new Map(),
          allowedOrigins: ['https://app.test'],
          onScan: async () => undefined,
        });
        expect(result).toEqual({ ok: true });
        const seen = await opened.page.evaluate(() => ({
          clicks: (window as unknown as { clicks: number }).clicks,
          log: (window as unknown as { log: string[] }).log,
        }));
        expect(seen).toEqual({ clicks: 1, log: ['down', 'open'] });
      } finally {
        await opened.close();
      }
    }
  });

  it('marks a card holding an icon-only button as holding a control it cannot name', async () => {
    const icon = variants.find((v) => v.name === 'thick border, unnamed icon button');
    if (!icon) throw new Error('no variant');
    const { seen } = await replay(icon.html, false, cardFlow);
    expect(seen[0]?.nestedUnreadable).toBe(true);
    const click = cardFlow.steps[0];
    if (!click) throw new Error('no click step');
    // "Order 123" is commit-like on its own; either way the step is never replayed past.
    expect(flowStepRisk(click, seen[0])).toBeDefined();
    expect(flowStepRisk(click, { ...seen[0], name: 'Shipment 123', field: false })?.kind).toBe(
      'unknown',
    );
  });

  it('reads a nested button’s name past the target’s long text', async () => {
    const long = variants.find((v) => v.name === 'thick border, long text');
    if (!long) throw new Error('no variant');
    const { seen } = await replay(long.html, false, cardFlow);
    expect(seen[0]?.nestedNames).toContain('Delete order');
  });
});

/*
 * Security review round 5 (#528). These hit normal live replays as much as spaced ones, so each
 * runs both ways, and "DELETE" must never fire.
 */
const HOVER_HEAD =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Orders</title>' +
  '<style>body{margin:0;font:16px/1 sans-serif} p{margin:0 0 4px} .card{width:300px;height:160px;border:1px solid;cursor:pointer;position:relative;text-align:center} .card .x{display:block;width:100%;height:30px;visibility:hidden} .card:hover .x{visibility:visible} :focus-visible{outline:2px solid}</style></head><body><main><script>window.log=[]</script>';
/** A card whose "Delete order" button only shows while the pointer is over the card. */
const hoverCard = (extraStyle = '', icon = '&#128465;'): string =>
  `${HOVER_HEAD}${extraStyle}<div class="card" ${OPEN}><p>Blue mug</p><button class="x" aria-label="Delete order" ${DEL}>${icon}</button></div>${TAIL}`;
const SVG = '<svg width="16" height="16" aria-hidden="true"><rect width="16" height="16" /></svg>';

/** A custom element whose shadow root wraps its light children in a Delete button. */
const slotted = (mode: 'open' | 'closed'): string =>
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Orders</title>' +
  '<style>body{margin:0;font:16px/1 sans-serif} p{margin:0 0 4px} .card{width:300px;height:160px;border:1px solid;cursor:pointer;position:relative;text-align:center} x-act{display:block}</style>' +
  `<script>customElements.define('x-act',class extends HTMLElement{constructor(){super();const r=this.attachShadow({mode:'${mode}'});r.innerHTML='<button style="display:block;width:100%;height:30px;font:inherit"><slot></slot></button>';r.querySelector('button').onclick=e=>{e.stopPropagation();window.log.push('DELETE')}}})</script>` +
  `</head><body><main><script>window.log=[]</script><div class="card" ${OPEN}><p>Blue mug</p><x-act><span style="display:block;line-height:26px">Details</span></x-act></div>${TAIL}`;

/** A page that moves the check's marks from the card onto its Remove button as they appear. */
const markMover = (delay: number): string =>
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Orders</title>' +
  '<style>body{margin:0;font:16px/1 sans-serif} p{margin:0 0 4px} .card{width:300px;height:160px;border:1px solid;position:relative;text-align:center} .rm{display:block;width:100%;height:30px}</style></head><body><main>' +
  `<script>window.log=[];new MutationObserver((ms)=>{for(const m of ms){const n=m.attributeName;if(!n||!n.startsWith('data-clear')||!m.target.classList.contains('card'))continue;const v=m.target.getAttribute(n);if(!v)continue;setTimeout(()=>{document.querySelector('.card').removeAttribute(n);document.querySelector('.rm').setAttribute(n,v)},${delay})}}).observe(document,{attributes:true,subtree:true})</script>` +
  `<div class="card" ${OPEN}><p>Blue mug</p><button class="rm" aria-label="Remove" ${DEL}>x</button></div>${TAIL}`;

interface LiveCase {
  name: string;
  html: string;
  flow: Flow;
}

const liveCases: LiveCase[] = [
  {
    name: 'hover-only Delete (visibility)',
    html: hoverCard(),
    flow: clickFlowAt({ css: '.card' }),
  },
  {
    name: 'hover-only Delete (display)',
    html: hoverCard(
      '<style>.card .x{visibility:visible!important;display:none}.card:hover .x{display:block}</style>',
      SVG,
    ),
    flow: clickFlowAt({ css: '.card' }),
  },
  {
    name: 'hover-only Delete, {role, name} target',
    html: hoverCard('', SVG),
    flow: clickFlowAt({ role: 'button', name: 'Blue mug' }),
  },
  {
    name: 'slotted content, closed shadow root',
    html: slotted('closed'),
    flow: clickFlowAt({ css: '.card' }),
  },
  {
    name: 'slotted content, open shadow root',
    html: slotted('open'),
    flow: clickFlowAt({ css: '.card' }),
  },
  {
    name: 'slotted content, closed root, "restore": "replay"',
    html: slotted('closed'),
    flow: clickFlowAt({ role: 'button', name: 'Blue mug Details' }, { restore: 'replay' }),
  },
  ...[0, 4, 10, 30].map((delay): LiveCase => ({
    name: `a page that moves the check's mark (${delay} ms)`,
    html: markMover(delay),
    flow: clickFlowAt({ css: '.card' }),
  })),
];

describe('replay clicks never press something nested in the target, live or spaced (round 5)', () => {
  it.each(liveCases.flatMap((c) => [false, true].map((spaced) => ({ ...c, spaced }))))(
    '$name (spaced: $spaced)',
    async ({ html, flow, spaced }) => {
      const { result, log } = await replay(html, spaced, flow);
      // The step opens the card or fails. Nothing nested is ever pressed.
      expect(log).not.toContain('DELETE');
      if (result.ok) expect(log).toEqual(['open']);
      else expect(log).toEqual([]);
    },
  );

  it('refuses a click that lands in slotted content inside a shadow-DOM control', async () => {
    const { result } = await replay(slotted('closed'), true, clickFlowAt({ css: '.card' }));
    // With the spacing the card's centre is on the slotted "Details": the shadow host sits between the hit and
    // the card, so the check can't tell whether its shadow tree wraps the text in a control.
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/shadow tree/);
  });

  it('reads a custom element with no open shadow root as a control it cannot name', async () => {
    const { seen } = await replay(slotted('closed'), false, clickFlowAt({ css: '.card' }));
    expect(seen[0]?.nestedUnreadable).toBe(true);
  });

  it('reads a hover-only nested button as a nested control', async () => {
    const { seen } = await replay(hoverCard(), false, clickFlowAt({ css: '.card' }));
    expect(seen[0]?.nestedNames).toContain('Delete order');
  });

  it('puts a space between block children, so names are not glued together', async () => {
    const page = `${HEAD}<div class="card" ${OPEN}><p>Blue mug</p><div>Remove</div></div>${TAIL}`;
    const { seen } = await replay(page, false, clickFlowAt({ css: '.card' }));
    expect(seen[0]?.name).toBe('Blue mug Remove');
    const click = clickFlowAt({ css: '.card' }).steps[0];
    if (!click) throw new Error('no click step');
    expect(flowStepRisk(click, seen[0])?.kind).toBe('commit');
  });
});

/*
 * Round 6 (#528): a listener on the document (React's delegated events) handles a nested `<div>`
 * with no role, no `tabindex` and no `onclick`, so nothing between the hit and the target looks
 * like a control. A text spacing replay clicks the element the live run clicked, so the spacing
 * can't move the click onto that `<div>`.
 */
const DELEGATED =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Basket</title>' +
  '<style>body{margin:0;font:16px/1 sans-serif} p{margin:0 0 4px} .card{width:300px;height:160px;border:1px solid;cursor:pointer;position:relative;text-align:center} .rm{height:30px;line-height:30px}</style></head><body><main>' +
  `<script>window.log=[];document.addEventListener('click',(e)=>{const a=e.target.closest('[data-k]');if(a){window.log.push('ACT:'+a.dataset.k);return}if(e.target.closest('.card'))window.log.push('open')})</script>` +
  '<div class="card" role="button" tabindex="0"><p>Blue mug</p><div class="rm" data-k="remove">Remove</div></div>' +
  '</main></body></html>';

describe('text spacing replays click the element the live run clicked (round 6)', () => {
  const cardFlow = clickFlowAt({ css: '.card' });

  it('never lets the spacing move the click onto a nested element a document listener handles', async () => {
    const live = await replay(DELEGATED, false, cardFlow);
    expect(live.result).toEqual({ ok: true });
    expect(live.log).toEqual(['open']);
    // The live run's click landed on the card itself (its centre is empty space).
    expect(live.leaves.get(0)).toMatchObject({ path: [] });
    const spaced = await replay(DELEGATED, true, cardFlow, live.leaves);
    expect(spaced.log).not.toContain('ACT:remove');
    if (spaced.result.ok) expect(spaced.log).toEqual(['open']);
    else {
      expect(spaced.log).toEqual([]);
      expect(spaced.result.declined).toBe('leaf');
    }
    // An unspaced replay with the same leaves still opens the card.
    const again = await replay(DELEGATED, false, cardFlow, live.leaves);
    expect(again.result).toEqual({ ok: true });
    expect(again.log).toEqual(['open']);
  });

  it('declines a click with no element recorded for the step, or one that is gone', async () => {
    const none = await replay(DELEGATED, true, cardFlow, new Map());
    expect(none.result.ok).toBe(false);
    if (!none.result.ok) expect(none.result.declined).toBe('leaf');
    expect(none.log).toEqual([]);
    const gone = await replay(
      DELEGATED,
      false,
      cardFlow,
      new Map([[0, { path: [{ index: 5, tag: 'div', print: '00000000' }] }]]),
    );
    expect(gone.result.ok).toBe(false);
    if (!gone.result.ok) expect(gone.result.declined).toBe('leaf');
    expect(gone.log).toEqual([]);
  });

  it('records the nested element a click landed on, and clicks it again', async () => {
    const page = `${HEAD}<button class="card" onclick="window.log.push('open')"><span>Add to bag</span></button>${TAIL}`;
    const flow = clickFlowAt({ role: 'button', name: 'Add to bag' });
    const live = await replay(page, false, flow);
    expect(live.leaves.get(0)).toMatchObject({ path: [{ index: 0, tag: 'span' }] });
    const spaced = await replay(page, true, flow, live.leaves);
    expect(spaced.result).toEqual({ ok: true });
    expect(spaced.log).toEqual(['open']);
  });

  it.each(liveCases)(
    '$name: a spaced replay with the live run’s elements never presses Delete',
    async ({ html, flow }) => {
      const live = await replay(html, false, flow);
      const spaced = await replay(html, true, flow, live.leaves);
      expect(spaced.log).not.toContain('DELETE');
      if (spaced.result.ok) expect(spaced.log).toEqual(['open']);
      else expect(spaced.log).toEqual([]);
    },
  );
});

/*
 * Round 7 (#528). The listener check reads the page's own listeners (they are listed per world),
 * a path step must still be the same element (its fingerprint), and a pseudo-element stands for
 * the element it belongs to.
 */
const FLEX_HEAD =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Basket</title>' +
  '<style>body{margin:0;font:16px/1 sans-serif} .card{width:300px;height:160px;border:1px solid;cursor:pointer;display:flex;flex-direction:column;justify-content:center} .big{flex:1;display:flex;align-items:center;justify-content:center} .small{height:30px;background:#eee} .t{flex:1;display:flex;align-items:center;justify-content:center} .rm{height:30px}</style></head><body><main>';
const DOC_LISTENER = `<script>window.log=[];document.addEventListener('click',(e)=>{const a=e.target.closest('[data-k]');if(a){window.log.push('ACT:'+a.dataset.k);return}if(e.target.closest('.card'))window.log.push('open')})</script>`;

const round7: LiveCase[] = [
  {
    // Vue, Svelte, Angular: a listener on the nested element itself, at the card's centre.
    name: 'nested div with its own addEventListener',
    html: `${FLEX_HEAD}<script>window.log=[]</script><div class="card" role="button" tabindex="0"><p style="margin:0">Blue mug</p><div class="small" aria-hidden="true" style="height:40px"></div><p style="margin:0">x</p></div><script>const c=document.querySelector('.card');c.addEventListener('click',()=>window.log.push('open'));c.querySelector('.small').addEventListener('click',(e)=>{e.stopPropagation();window.log.push('ACT:remove')})</script>${TAIL}`,
    flow: clickFlowAt({ css: '.card' }),
  },
  {
    name: 'a listener added to the live run’s element when the spacing applies',
    html: `${FLEX_HEAD}<script>window.log=[];document.addEventListener('click',(e)=>{if(e.target.closest('.card'))window.log.push('open')})</script><div class="card" role="button" tabindex="0"><div class="big"></div><div class="small"></div></div><script>const L=document.querySelector('.big');window.ready=false;new ResizeObserver(()=>{if(getComputedStyle(L).letterSpacing!=='normal'&&!L.x){L.x=1;L.addEventListener('click',()=>window.log.push('ACT:inner'))};window.ready=true}).observe(L)</script>${TAIL}`,
    flow: clickFlowAt({ css: '.card' }),
  },
  {
    // The same tag at the same place, but another delegated action after a re-order.
    name: 'a re-order that puts another action at the live run’s position',
    html: `${FLEX_HEAD}${DOC_LISTENER}<div class="card" role="button" tabindex="0" aria-label="Blue mug"><div class="t">Blue mug</div><div class="rm" data-k="remove">Remove</div></div><script>const c=document.querySelector('.card');window.ready=false;new ResizeObserver(()=>{const t=c.querySelector('.t');if(getComputedStyle(t).letterSpacing!=='normal'){const r=c.querySelector('[data-k=remove]');if(c.firstElementChild!==r){c.prepend(r);r.className='t';t.className='rm'}};window.ready=true}).observe(c.querySelector('.t'))</script>${TAIL}`,
    flow: clickFlowAt({ css: '.card' }),
  },
  {
    // An unkeyed re-render: the same node keeps its place, but its action changes.
    name: 'an unkeyed re-render that changes the element’s action',
    html: `${FLEX_HEAD}${DOC_LISTENER}<div class="card" role="button" tabindex="0" aria-label="Blue mug"><div class="t">Blue mug</div><div class="rm">x</div></div><script>const c=document.querySelector('.card');window.ready=false;new ResizeObserver(()=>{const t=c.children[0];if(getComputedStyle(t).letterSpacing!=='normal'){t.dataset.k='remove';t.textContent='Remove'};window.ready=true}).observe(c.children[0])</script>${TAIL}`,
    flow: clickFlowAt({ css: '.card' }),
  },
  {
    // An icon-only delegated action that a measured layout moves first under the spacing.
    name: 'an icon-only action moved to the live run’s position',
    html: `${FLEX_HEAD}${DOC_LISTENER}<div class="card" role="button" tabindex="0"><div class="big"><span>Blue mug</span></div><div class="small" data-k="remove" aria-hidden="true"></div></div><script>const c=document.querySelector('.card');window.ready=false;new ResizeObserver(()=>{const t=c.querySelector('span');if(t.offsetWidth>80){const r=c.querySelector('[data-k]');if(c.firstElementChild!==r){c.prepend(r);r.className='big';c.children[1].className='small'}};window.ready=true}).observe(c.querySelector('span'))</script>${TAIL}`,
    flow: clickFlowAt({ css: '.card' }),
  },
];

describe('the listener check, element fingerprints and pseudo-elements (round 7)', () => {
  it.each(round7)(
    '$name: the spaced replay fires nothing the live run didn’t',
    async ({ html, flow }) => {
      const live = await replay(html, false, flow);
      const spaced = await replay(html, true, flow, live.leaves);
      expect(spaced.log.filter((l) => !live.log.includes(l))).toEqual([]);
      if (spaced.result.ok) expect(spaced.log).toEqual(live.log);
      else expect(spaced.log).toEqual([]);
    },
  );

  it('clicks a nested div with its own click listener on the live run, as a plain click would, and replays it', async () => {
    const own = round7[0];
    if (!own) throw new Error('no case');
    const live = await replay(own.html, false, own.flow);
    // Round 9: the live run clicks the centre, on the div, and records its listener.
    expect(live.result).toEqual({ ok: true });
    expect(live.log).toEqual(['ACT:remove']);
    expect(live.leaves.get(0)).toMatchObject({
      path: [{ tag: 'div' }],
      heard: [{ at: 0, sigs: [expect.stringMatching(/^[0-9a-f]{16}$/)] }],
    });
    for (const spaced of [true, false]) {
      const again = await replay(own.html, spaced, own.flow, live.leaves);
      expect(again.result).toEqual({ ok: true });
      expect(again.log).toEqual(['ACT:remove']);
    }
  });

  it('declines a replay whose element gets a click listener only when the spacing applies', async () => {
    const added = round7[1];
    if (!added) throw new Error('no case');
    const live = await replay(added.html, false, added.flow);
    expect(live.result).toEqual({ ok: true });
    expect(live.log).toEqual(['open']);
    const spaced = await replay(added.html, true, added.flow, live.leaves);
    expect(spaced.result.ok).toBe(false);
    if (!spaced.result.ok) expect(spaced.result.declined).toBe('nested');
    expect(spaced.log).toEqual([]);
  });

  it('declines when the element at the live run’s position is another one now', async () => {
    // (The re-order case may not re-order, depending on when the style sheet lands; it is in
    // the safety cases above.)
    for (const c of [round7[3], round7[4]]) {
      if (!c) throw new Error('no case');
      const live = await replay(c.html, false, c.flow);
      expect(live.result).toEqual({ ok: true });
      const spaced = await replay(c.html, true, c.flow, live.leaves);
      expect(spaced.result.ok).toBe(false);
      if (!spaced.result.ok) expect(spaced.result.declined).toBe('leaf');
    }
  });

  it('records the target itself when the click lands on its own pseudo-element', async () => {
    const page = `${HEAD}<style>.card{position:relative}.card::after{content:'';position:absolute;inset:0}</style><div class="card" ${OPEN}><p>Blue mug</p><p>In stock</p><div class="spacer"></div><p>x</p></div>${TAIL}`;
    const live = await replay(page, false, clickFlowAt({ css: '.card' }));
    expect(live.result).toEqual({ ok: true });
    expect(live.leaves.get(0)).toMatchObject({ path: [] });
    const spaced = await replay(page, true, clickFlowAt({ css: '.card' }), live.leaves);
    expect(spaced.result).toEqual({ ok: true });
    expect(spaced.log).toEqual(['open']);
  });
});

/*
 * Round 8 (#528): live replays must click what a plain `locator.click()` clicked (the replay
 * before this check), apart from what the check declines for a real safety reason.
 */
const LIVE_HEAD =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Shop</title>' +
  '<style>body{margin:20px;font:16px/1.2 sans-serif} button,a{padding:8px 12px;display:inline-flex;align-items:center;gap:6px}</style></head><body><main><script>window.log=[]</script>';
const live = (body: string, script = ''): string =>
  `${LIVE_HEAD}${body}</main><script>${script}</script></body></html>`;
const SPRITE =
  '<svg style="display:none"><symbol id="i-trash" viewBox="0 0 24 24"><path d="M3 3h18v18H3z"/></symbol></svg>';
const onB = (sel: string): string =>
  `document.querySelector('${sel}').addEventListener('click',()=>window.log.push('open'));`;
const SLOTTED_SAVE = `customElements.define('my-btn',class extends HTMLElement{constructor(){super();const r=this.attachShadow({mode:'open'});r.innerHTML='<button style="padding:10px 20px"><slot></slot></button>';r.querySelector('button').addEventListener('click',()=>window.log.push('open'))}})`;

const liveClicks: LiveCase[] = [
  {
    name: 'icon-only button with an SVG sprite (<use>)',
    html: live(
      `${SPRITE}<button aria-label="Delete" onclick="window.log.push('open')"><svg width="24" height="24"><use href="#i-trash"/></svg></button>`,
    ),
    flow: clickFlowAt({ role: 'button', name: 'Delete' }),
  },
  {
    name: 'link holding a broken image',
    html: live(
      `<a href="#x" onclick="window.log.push('open');return false"><img src="/missing.png" alt="Home" width="120" height="40"></a>`,
    ),
    flow: clickFlowAt({ role: 'link', name: 'Home' }),
  },
  {
    name: 'web-component button with a slotted label',
    html: live('<my-btn>Save</my-btn>', SLOTTED_SAVE),
    flow: clickFlowAt({ role: 'button', name: 'Save' }),
  },
  {
    name: 'inner span with an empty click listener',
    html: live(
      '<button id="b"><span class="c">Save</span></button>',
      `${onB('#b')}document.querySelector('.c').addEventListener('click',()=>{});`,
    ),
    flow: clickFlowAt({ role: 'button', name: 'Save' }),
  },
  {
    name: 'icon with tooltip listeners (mouseenter, focusin, touchstart)',
    html: live(
      '<button id="b"><i class="ic" style="display:inline-block;width:60px;height:24px;background:#ccc"></i> Share</button>',
      `${onB('#b')}const i=document.querySelector('.ic');i.addEventListener('mouseenter',()=>{});i.addEventListener('focusin',()=>{});i.addEventListener('touchstart',()=>{},{passive:true});`,
    ),
    flow: clickFlowAt({ role: 'button', name: 'Share' }),
  },
  {
    name: 'analytics click listeners on every element',
    html: live(
      '<a href="#x" id="a"><span class="lbl">Pricing</span></a>',
      `${onB('#a')}document.querySelectorAll('body *').forEach((e)=>e.addEventListener('click',()=>{},{passive:true}));`,
    ),
    flow: clickFlowAt({ role: 'link', name: 'Pricing' }),
  },
  {
    name: 'ripple pointerdown listener on the inner span',
    html: live(
      '<button id="b"><span class="ripple" style="padding:6px 30px">Buy</span></button>',
      `${onB('#b')}document.querySelector('.ripple').addEventListener('pointerdown',()=>{},{passive:true});`,
    ),
    flow: clickFlowAt({ role: 'button', name: 'Buy' }),
  },
];

/** A card link whose inner element changes on hover, or carries a countdown. */
const HOVER_CARD =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Shop</title>' +
  '<style>body{margin:0;font:16px/1.2 sans-serif} .card{display:block;width:300px;padding:20px;border:1px solid;color:inherit;text-decoration:none} .in{display:block;padding:20px;background:#eee}</style></head><body><main>' +
  `<script>window.log=[];document.addEventListener('click',(e)=>{if(e.target.closest('.card')){e.preventDefault();window.log.push('open')}})</script>`;
const hoverCases: LiveCase[] = [
  {
    name: 'hover swaps the inner text',
    html: `${HOVER_CARD}<a class="card" href="#x"><span class="in">Following</span></a><script>const c=document.querySelector('.card'),s=c.querySelector('.in');c.addEventListener('mouseenter',()=>{s.textContent='Unfollow'});c.addEventListener('mouseleave',()=>{s.textContent='Following'})</script></main></body></html>`,
    flow: clickFlowAt({ css: '.card' }),
  },
  {
    name: 'hover sets data-state on the inner element',
    html: `${HOVER_CARD}<a class="card" href="#x"><span class="in" data-state="closed">Share</span></a><script>const c=document.querySelector('.card'),s=c.querySelector('.in');c.addEventListener('pointerenter',()=>{s.dataset.state='delayed-open'});c.addEventListener('pointerleave',()=>{s.dataset.state='closed'})</script></main></body></html>`,
    flow: clickFlowAt({ css: '.card' }),
  },
  {
    name: 'hover sets data-hovered on the inner element',
    html: `${HOVER_CARD}<a class="card" href="#x"><span class="in">Share</span></a><script>const s=document.querySelector('.in');s.addEventListener('pointerenter',()=>{s.dataset.hovered='true'});s.addEventListener('pointerleave',()=>{delete s.dataset.hovered})</script></main></body></html>`,
    flow: clickFlowAt({ css: '.card' }),
  },
  {
    name: 'a countdown elsewhere in the card',
    html: `${HOVER_CARD}<a class="card" href="#x"><div class="body"><span class="in">Blue mug</span><small class="cd"></small></div></a><script>const cd=document.querySelector('.cd');setInterval(()=>{cd.textContent='ends in '+(Math.floor(Date.now()/50)%100000)},50)</script></main></body></html>`,
    flow: clickFlowAt({ css: '.card' }),
  },
];

describe('live replays click what a plain click clicked (round 8)', () => {
  it.each(liveClicks)('$name: clicks on the live run', async ({ html, flow }) => {
    const { result, log } = await replay(html, false, flow);
    expect(result).toEqual({ ok: true });
    expect(log).toEqual(['open']);
  });

  it('replays a slotted web-component label on the same element, spaced and not', async () => {
    const wc = liveClicks.find((c) => c.name.startsWith('web-component'));
    if (!wc) throw new Error('no case');
    const first = await replay(wc.html, false, wc.flow);
    // The event path starts at the shadow button's <slot>.
    expect(first.leaves.get(0)).toMatchObject({ path: [{ tag: 'slot' }] });
    for (const spaced of [true, false]) {
      const again = await replay(wc.html, spaced, wc.flow, first.leaves);
      expect(again.result).toEqual({ ok: true });
      expect(again.log).toEqual(['open']);
    }
  });

  it.each(hoverCases)(
    '$name: the spaced and control replays still click the live run’s element',
    async ({ html, flow }) => {
      const first = await replay(html, false, flow);
      expect(first.result).toEqual({ ok: true });
      for (const spaced of [true, false]) {
        const again = await replay(html, spaced, flow, first.leaves);
        expect(again.result).toEqual({ ok: true });
        expect(again.log).toEqual(['open']);
      }
    },
  );

  // The live run's element, recorded on a page without the listener; the replays meet a page
  // where that element has one. The live run didn't hear it there, so the click declines.
  const CARD_IN =
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Shop</title>' +
    '<style>body{margin:0;font:16px/1 sans-serif} .card{width:300px;height:160px;border:1px solid;cursor:pointer;display:flex;align-items:center;justify-content:center} .in{width:200px;height:60px;background:#eee}</style></head><body><main>' +
    `<script>window.log=[];document.addEventListener('click',(e)=>{if(e.target.closest('.card'))window.log.push('open')})</script>` +
    '<div class="card" role="button" tabindex="0" aria-label="Blue mug"><div class="in">Blue mug</div></div>';
  it.each(['click', 'DOMActivate', 'selectstart'])(
    'declines a replay whose element now has a %s listener',
    async (type) => {
      const plain = `${CARD_IN}</main></body></html>`;
      const first = await replay(plain, false, clickFlowAt({ css: '.card' }));
      expect(first.result).toEqual({ ok: true });
      expect(first.leaves.get(0)).toMatchObject({ path: [{ tag: 'div' }] });
      const withListener = `${CARD_IN}</main><script>document.querySelector('.in').addEventListener('${type}',()=>window.log.push('ACT'))</script></body></html>`;
      const again = await replay(withListener, true, clickFlowAt({ css: '.card' }), first.leaves);
      expect(again.result.ok).toBe(false);
      if (!again.result.ok) expect(again.result.declined).toBe('nested');
      expect(again.log).toEqual([]);
    },
  );

  it('declines a replay whose element changed only its class (icon fonts)', async () => {
    const page = (icon: string): string =>
      `${CARD_IN.replace('<div class="in">Blue mug</div>', `<i class="in ${icon}"></i>`)}</main></body></html>`;
    const first = await replay(page('ic-eye'), false, clickFlowAt({ css: '.card' }));
    expect(first.result).toEqual({ ok: true });
    const again = await replay(page('ic-trash'), true, clickFlowAt({ css: '.card' }), first.leaves);
    expect(again.result.ok).toBe(false);
    if (!again.result.ok) expect(again.result.declined).toBe('leaf');
  });
});

/*
 * Round 9 (#528). Text slotted into a closed shadow root (or past the scan's bound) can't be
 * followed, so a text spacing replay declines a host the path reached from its light DOM. And a
 * live replay clicks an element with click listeners of its own as a plain click would: the
 * replays click the same element, and let through only the listeners the live run heard there.
 */
const SLOT_PAGE = (body: string, script: string): string =>
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Cards</title>' +
  '<style>body{margin:20px;font:16px/1.2 sans-serif}</style></head><body><main>' +
  `<script>window.log=[]</script>${body}</main><script>${script}</script></body></html>`;
/** A card whose shadow tree wraps its slot in a Delete button once the spacing applies. */
const RERENDER = (mode: 'open' | 'closed'): string =>
  `customElements.define('x-k',class extends HTMLElement{constructor(){super();const r=this.attachShadow({mode:'${mode}'});r.innerHTML='<span id=w style="display:inline-block;padding:10px"><slot></slot></span>';this.addEventListener('click',()=>window.log.push('open'));const w=r.getElementById('w');window.ready=false;new ResizeObserver(()=>{if(getComputedStyle(w).letterSpacing!=='normal'&&!w.x){w.x=1;w.innerHTML='<button style="font:inherit;padding:10px;border:0"><slot></slot></button>';w.querySelector('button').addEventListener('click',(e)=>{e.stopPropagation();window.log.push('DELETE')})};window.ready=true}).observe(w)}});`;
const PAD = Array.from({ length: 250 }, () => '<i slot="none"></i>').join('');
const slotCases: LiveCase[] = [
  {
    name: 'closed root re-rendering its default slot into a button',
    html: SLOT_PAGE(
      '<x-k role="button" tabindex="0" style="display:inline-block">Open card now</x-k>',
      RERENDER('closed'),
    ),
    flow: clickFlowAt({ css: 'x-k' }),
  },
  {
    name: 'open root with 250 element children before the text',
    html: SLOT_PAGE(
      `<x-k role="button" tabindex="0" style="display:inline-block">${PAD}Open card now</x-k>`,
      RERENDER('open'),
    ),
    flow: clickFlowAt({ css: 'x-k' }),
  },
];

const innerClick = (sel: string, act: string): string =>
  `document.querySelector('${sel}').addEventListener('click',()=>window.log.push('${act}'));`;
const innerCases: LiveCase[] = [
  {
    name: 'link whose only handler is on its inner span',
    html: SLOT_PAGE(
      '<a href="#" onclick="return false" style="display:inline-block;padding:8px 12px"><span class="lbl">Go next</span></a>',
      innerClick('.lbl', 'ACT:go'),
    ),
    flow: clickFlowAt({ role: 'link', name: 'Go next' }),
  },
  {
    name: 'button whose only handler is on its inner span',
    html: SLOT_PAGE(
      '<button style="padding:10px 20px"><span class="lbl">Save</span></button>',
      innerClick('.lbl', 'ACT:save'),
    ),
    flow: clickFlowAt({ role: 'button', name: 'Save' }),
  },
];

describe('closed slots, and listeners the live run heard (round 9)', () => {
  it.each(slotCases)('$name: the spaced replay never presses Delete', async ({ html, flow }) => {
    const live = await replay(html, false, flow);
    expect(live.result).toEqual({ ok: true });
    expect(live.log).toEqual(['open']);
    const spaced = await replay(html, true, flow, live.leaves);
    expect(spaced.log).not.toContain('DELETE');
    expect(spaced.result.ok).toBe(false);
    expect(spaced.log).toEqual([]);
  });

  it.each(innerCases)(
    '$name: the live run does what a plain click does, and the replays do it again',
    async ({ html, flow }) => {
      const live = await replay(html, false, flow);
      expect(live.result).toEqual({ ok: true });
      expect(live.log).toHaveLength(1);
      expect(live.leaves.get(0)).toMatchObject({
        path: [{ tag: 'span' }],
        heard: [{ at: 0, sigs: [expect.stringMatching(/^[0-9a-f]{16}$/)] }],
      });
      for (const spaced of [true, false]) {
        const again = await replay(html, spaced, flow, live.leaves);
        expect(again.result).toEqual({ ok: true });
        expect(again.log).toEqual(live.log);
      }
    },
  );
});

/*
 * Round 9, follow-up (#528). A text spacing replay compares listener signatures (type, capture,
 * place in the script and the handler's code) per element on the path and on the target, not only
 * listener types, and the target's own `title`, `aria-*` and `data-*` attributes. Each case below
 * changes a listener when the card grows under the spacing, so the spaced replay must decline.
 */
const GROW_CARD = (body: string, script: string): string =>
  SLOT_PAGE(
    `<div role="button" tabindex="0" id="card" style="width:200px;border:1px solid">${body}<span>Footer text that wraps when spaced out a lot</span></div>`,
    `const card=document.getElementById('card');${script}`,
  );
const GROWN = 'card.offsetHeight>110';
const sigCases: LiveCase[] = [
  {
    name: 'a second click listener of a type the element already had',
    html: GROW_CARD(
      '<span id="b" style="display:block;height:60px">Blue mug</span>',
      `card.addEventListener('click',()=>window.log.push('open'));const b=document.getElementById('b');b.addEventListener('click',()=>{});let on=0;window.ready=false;new ResizeObserver(()=>{if(${GROWN}&&!on){on=1;b.addEventListener('click',(e)=>{e.stopPropagation();window.log.push('DELETE')})};window.ready=true}).observe(card);`,
    ),
    flow: clickFlowAt({ css: '#card' }),
  },
  {
    name: 'an onclick property swapped for another handler',
    html: GROW_CARD(
      '<span id="b" style="display:block;height:60px">Blue mug</span>',
      `card.addEventListener('click',()=>window.log.push('open'));const b=document.getElementById('b');b.onclick=()=>window.log.push('sel');window.ready=false;new ResizeObserver(()=>{b.onclick=${GROWN}?(e)=>{e.stopPropagation();window.log.push('DELETE')}:()=>window.log.push('sel');window.ready=true}).observe(card);`,
    ),
    flow: clickFlowAt({ css: '#card' }),
  },
  {
    // The attribute is set again only when its text changes. Chromium gives a listener made from
    // an `onclick` attribute the parser's position while the document is still loading, and 0:0
    // after the load event, so setting the same text from every callback gave the live run and
    // the control replay different signatures when one's first callback came before the load
    // event and the other's after it (#575).
    name: 'an onclick attribute rewritten',
    html: GROW_CARD(
      `<span id="b" onclick="window.log.push('sel')" style="display:block;height:60px">Blue mug</span>`,
      `card.addEventListener('click',()=>window.log.push('open'));const b=document.getElementById('b');window.ready=false;new ResizeObserver(()=>{const v=${GROWN}?"event.stopPropagation();window.log.push('DELETE')":"window.log.push('sel')";if(b.getAttribute('onclick')!==v)b.setAttribute('onclick',v);window.ready=true}).observe(card);`,
    ),
    flow: clickFlowAt({ css: '#card' }),
  },
  {
    name: 'a capture listener added to the target itself',
    html: GROW_CARD(
      '<span id="b" style="display:block;height:60px">Blue mug</span>',
      `card.addEventListener('click',()=>window.log.push('open'));let on=0;window.ready=false;new ResizeObserver(()=>{if(${GROWN}&&!on){on=1;card.addEventListener('click',(e)=>{e.stopImmediatePropagation();window.log.push('DELETE')},{capture:true})};window.ready=true}).observe(card);`,
    ),
    flow: clickFlowAt({ css: '#card' }),
  },
  {
    name: 'a delegated listener reading the target’s data attribute',
    html: GROW_CARD(
      '<span style="display:block;height:60px">Blue mug</span>',
      `card.dataset.act='open';document.addEventListener('click',(e)=>{const c=e.target.closest('[data-act]');if(c)window.log.push(c.dataset.act.toUpperCase())});window.ready=false;new ResizeObserver(()=>{card.dataset.act=${GROWN}?'delete':'open';window.ready=true}).observe(card);`,
    ),
    flow: clickFlowAt({ css: '#card' }),
  },
];

/** Cards whose only nested action is a `<div onclick>`, named by aria-label, title or nothing. */
const ONCLICK_CARD = (inner: string): string =>
  SLOT_PAGE(
    `<div class="card" role="button" tabindex="0" style="width:300px;border:1px solid" onclick="window.log.push('open')"><div style="height:80px">Blue mug</div>${inner}</div>`,
    '',
  );

describe('listener signatures and onclick names (round 9, follow-up)', () => {
  it.each(sigCases)('$name: the spaced replay declines', async ({ html, flow }) => {
    const live = await replay(html, false, flow);
    expect(live.result).toEqual({ ok: true });
    const spaced = await replay(html, true, flow, live.leaves);
    expect(spaced.result.ok).toBe(false);
    expect(spaced.log).toEqual([]);
    // Without the spacing, the same replay still acts as the live run did.
    const control = await replay(html, false, flow, live.leaves);
    expect(control.result).toEqual({ ok: true });
    expect(control.log).toEqual(live.log);
  });

  it.each([
    { inner: `<div ${DEL} aria-label="Delete">&#128465;</div>`, kind: 'commit' },
    { inner: `<div ${DEL}><svg width="16" height="16"></svg></div>`, kind: 'unknown' },
    { inner: `<div ${DEL} title="Remove from basket">&times;</div>`, kind: 'commit' },
  ])('reads a nested onclick div for the step’s risk: $kind', async ({ inner, kind }) => {
    const flow = clickFlowAt({ css: '.card' });
    const { seen } = await replay(ONCLICK_CARD(inner), false, flow);
    const click = flow.steps[0];
    if (!click) throw new Error('no click step');
    expect(flowStepRisk(click, seen[0])?.kind).toBe(kind);
  });
});
