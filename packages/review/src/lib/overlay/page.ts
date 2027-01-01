import type { GroupMode } from '../schema.js';
import type { LiveReading } from '../screen-reader.js';
import type {
  OverlayApi,
  OverlayConfig,
  OverlayFocusStop,
  OverlayItem,
  OverlayMessage,
  OverlayOrderBox,
  OverlayPageStop,
} from './types.js';

/**
 * The review overlay. Runs inside the reviewed page (installed with `page.addInitScript`), so it
 * must be self-contained: no imports at runtime, no closures over module scope.
 *
 * - Everything renders in an open shadow root on a zero-size, fixed host element, so page styles
 *   don't leak in and the page's layout doesn't change. Open (not closed) so assistive technology,
 *   Playwright and Clear A11Y itself can test the overlay.
 * - Page scripts are untrusted: actions only count for trusted (real user) events, and messages to
 *   Node carry a per-session token captured before any page script runs.
 * - Shortcuts: Alt+Shift+<key> anywhere; plain A / D / S while focus is in the panel (WCAG 2.1.4:
 *   single-key shortcuts only when the component has focus).
 */
export function reviewOverlay(config: OverlayConfig): void {
  type Win = Window & Record<string, unknown>;
  const win = window as unknown as Win;
  if (win[config.global]) return;
  // Captured now, before page scripts can replace it.
  const binding = win[config.binding] as
    ((token: string, msg: OverlayMessage) => unknown) | undefined;
  const send = (msg: OverlayMessage) => {
    const fn = binding ?? (win[config.binding] as typeof binding);
    try {
      void Promise.resolve(fn?.(config.token, msg)).catch(() => undefined);
    } catch {
      // The binding is gone (page closing).
    }
  };

  let host: HTMLElement | null = null;
  let root: ShadowRoot | null = null;
  let item: OverlayItem | null = null;
  let target: Element | null = null;
  let picked: Element | null = null;
  let lastPageFocus: Element | null = null;
  /**
   * Page elements in the order they got focus, with how (#182): `key` after a key press, `pointer`
   * for a click on the page (which starts a new trail), `other` for focus moved before any input.
   * Read when an issue is logged, for the keyboard path to the element.
   */
  let trail: Element[] = [];
  let trailVia: ('key' | 'pointer' | 'other')[] = [];
  let lastInput: 'key' | 'pointer' | null = null;
  const TRAIL_MAX = 100;
  /** The page stop on screen, in a review that walks a WCAG-EM sample (#183 item 4). */
  let stop: OverlayPageStop | null = null;
  /** The view a new issue returns to: the finding or the page stop. */
  let base: 'item' | 'page' = 'item';
  let view: 'item' | 'manual' | 'page' = 'item';
  let picking = false;
  let busy = false;
  let corner: 'br' | 'bl' | 'tr' | 'tl' | null = null;
  let shownOnce = false;
  let frame = 0;
  let refocus = false;
  let timer = 0;
  /** The tester's choice: draw the reading-order numbers over the page (#199 item 6). */
  let orderShown = true;
  /**
   * The element of the virtual screen reader reading the tester asked for (#398), while Node reads
   * it, and how the panel names it. Null when no reading is pending.
   */
  let readEl: Element | null = null;
  let readLabel = '';
  const q = <T extends Element = HTMLElement>(sel: string) => root?.querySelector(sel) as T | null;

  const STYLE = `
:host([data-capturing]) *{opacity:0!important;transition:none!important}
:host{all:initial!important;position:fixed!important;top:0!important;left:0!important;width:0!important;height:0!important;overflow:visible!important;z-index:2147483647!important;display:block!important;contain:none!important}
*,*::before,*::after{box-sizing:border-box}
[hidden]{display:none!important}
.hl{position:fixed;pointer-events:none;border:3px solid #b0005b;box-shadow:0 0 0 2px #fff;border-radius:4px}
.hl.pick{border-style:dashed}
svg.path{position:fixed;left:0;top:0;pointer-events:none;overflow:visible}
.stop{position:fixed;pointer-events:none;width:24px;height:24px;border-radius:50%;background:#0b4dbd;border:2px solid #fff;box-shadow:0 0 0 1px #1b1b1b}
.stop.back{background:#b3261e}
.stop::before{content:attr(data-n);display:block;color:#fff;font:700 12px/20px system-ui,sans-serif;text-align:center}
.stop.order{border-radius:4px}
.order-box{position:fixed;pointer-events:none;border:2px dashed #0b4dbd;border-radius:3px;box-shadow:0 0 0 1px #fff}
.panel{position:fixed;pointer-events:auto;width:min(24rem,calc(100vw - 16px));max-height:calc(100vh - 16px);overflow:auto;background:#fff;color:#1b1b1b;border:2px solid #1b1b1b;border-radius:8px;box-shadow:0 4px 18px rgba(0,0,0,.35);font:15px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-align:left;letter-spacing:normal;word-spacing:normal}
.panel[data-corner=br]{right:8px;bottom:8px}.panel[data-corner=bl]{left:8px;bottom:8px}
.panel[data-corner=tr]{right:8px;top:8px}.panel[data-corner=tl]{left:8px;top:8px}
.bar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;background:#1b1b1b;color:#fff}
h2,h3{margin:0;font-size:15px;font-weight:700}
h2:focus,h3:focus{outline:3px solid #ffbf47;outline-offset:2px}
.body{padding:10px;background:#fff}
/* Own opaque backgrounds: contrast tools resolve the colour on the text itself, whatever the page has underneath the fixed panel. */
.body p,.body label,.body li,.body summary,.body h3,.body section,.body fieldset,.body legend,.body table,.body caption,.body th,.body td,.body ol{background:#fff}
p{margin:0 0 8px}
code{font:13px/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:#eef0f3;color:#1b1b1b;padding:0 3px;border-radius:3px;overflow-wrap:anywhere}
.tier{display:inline-block;font-weight:700;padding:0 6px;border:1px solid #1b1b1b;border-radius:4px}
.tier[data-tier=violation]{background:#fde8e7;color:#8a1c14}.tier[data-tier=likely]{background:#fff3d6;color:#5c3d00}.tier[data-tier=needs-review]{background:#e6efff;color:#0b3a8c}
.question{background:#f3f4f6;border-left:4px solid #0b4dbd;padding:6px 8px}
.warn{background:#fff3d6;border-left:4px solid #8a5a00;padding:6px 8px}
.saved{font-weight:600}
label{display:block;font-weight:600;margin:8px 0 4px}
textarea,select{display:block;width:100%;font:inherit;color:#1b1b1b;background:#fff;border:1px solid #5c5c5c;border-radius:4px;padding:6px;min-height:44px}
textarea{resize:vertical}
.group-count{font-weight:600}
.notice{background:#e8f3ec;border-left:4px solid #1e6b3a;padding:6px 8px}
.earlier{background:#f3f4f6;border-left:4px solid #5c5c5c;padding:6px 8px}
fieldset{margin:8px 0 0;padding:4px 8px 8px;border:1px solid #5c5c5c;border-radius:4px;min-width:0}
legend{font-weight:600;padding:0 4px}
label.radio{display:flex;align-items:center;gap:8px;font-weight:400;margin:4px 0;min-height:32px}
input[type=radio],input[type=checkbox]{width:24px;height:24px;margin:0;flex:none;accent-color:#0b4dbd}
.actions,.more{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 0}
button{font:inherit;font-weight:600;min-height:32px;min-width:44px;padding:4px 10px;border-radius:6px;border:2px solid #1b1b1b;background:#fff;color:#1b1b1b;cursor:pointer}
button.primary{background:#0b4dbd;border-color:#0b4dbd;color:#fff}
button.danger{background:#8a1c14;border-color:#8a1c14;color:#fff}
.bar button{border-color:#fff;background:#1b1b1b;color:#fff}
button:focus-visible,textarea:focus-visible,select:focus-visible,summary:focus-visible,input:focus-visible{outline:3px solid #ffbf47;outline-offset:2px;box-shadow:0 0 0 5px #1b1b1b}
button[aria-disabled=true]{opacity:.7;cursor:progress}
.keys{margin:6px 0 0;font-size:13px;color:#333}
details{margin-top:10px}summary{cursor:pointer;font-weight:600}
ul{margin:6px 0 0;padding-left:18px}
.ctx-table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:13px;margin:6px 0 0}
.ctx-table caption{text-align:left;font-weight:600;padding:0 0 4px}
.ctx-table th,.ctx-table td{border:1px solid #5c5c5c;padding:3px 5px;text-align:left;vertical-align:top;overflow-wrap:anywhere}
.ctx-table thead th{background:#eef0f3}
.ctx-table tr.here th,.ctx-table tr.here td{border-width:2px;border-color:#1b1b1b}
.ctx-note{display:block;font-style:italic;font-weight:400}
ul.ctx-list{list-style:none;padding-left:0;margin:6px 0 0;font-size:13px}
ul.ctx-list li{margin:0 0 4px;padding:2px 4px 2px 6px;border-left:3px solid #8a8a8a}
ul.ctx-list li.flagged{border-left-color:#8a5a00;background:#fff3d6}
.ctx>summary{padding:2px 0;min-height:24px}
.lvl{font:700 12px/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.flag{display:block;font-weight:600;color:#5c3d00}
ol.ctx-list{list-style:decimal;padding-left:26px}
ol.ctx-list li{border-left:0;padding:0 0 0 2px}
.speech-h{font-weight:600;margin:8px 0 0}
pre.speech-tree{margin:4px 0 0;padding:4px 6px;font:12px/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:#eef0f3;color:#1b1b1b;border-radius:3px;white-space:pre-wrap;overflow-wrap:anywhere}
.read-lines li{overflow-wrap:anywhere}
.speech-confirmed{background:#e8f3ec;border-left:4px solid #1e6b3a;padding:4px 8px;margin:6px 0 0}
.error{color:#8a1c14;font-weight:600}
ul.gallery-list{list-style:none;padding-left:0;margin:6px 0 0}
.gal-item{margin:0 0 10px;padding:6px;border:1px solid #5c5c5c;border-radius:4px;background:#fff}
.gal-item.on{border:2px solid #0b4dbd;padding:5px}
.gal-fig{margin:0;background:#fff}
.gal-crop{display:block;max-width:100%;height:auto;max-height:160px;object-fit:contain;border:1px solid #8a8a8a;background:#fff}
.gal-fig figcaption,.gal-caption{font-size:13px;margin:4px 0 0;overflow-wrap:anywhere;background:#fff}
.gal-item .more{margin:4px 0 0}
.status{margin:0;padding:0 10px 8px;min-height:0}
.status:empty{padding:0}
.sr{position:fixed;left:0;top:0;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
@media (prefers-reduced-motion:no-preference){.panel{transition:none}}
@media (forced-colors:active){.hl{border-color:Highlight}.panel{border-color:CanvasText}}
`;

  const SKELETON = `
<div class="hl" hidden></div>
<p class="sr item-status" role="status"></p>
<aside class="panel" data-corner="br" aria-labelledby="cr-title">
  <div class="bar">
    <h2 id="cr-title" tabindex="-1">Clear A11Y review</h2>
    <button type="button" data-act="collapse" aria-expanded="true" aria-controls="cr-body" aria-keyshortcuts="Alt+Shift+H">Hide</button>
  </div>
  <div class="body" id="cr-body">
    <section class="item-view" aria-label="Finding">
      <p class="notice" hidden></p>
      <p><span class="tier"></span> <span class="sc"></span></p>
      <p class="msg"></p>
      <p class="question" hidden><strong>Question:</strong> <span class="qtext"></span></p>
      <fieldset class="gallery" hidden>
        <legend class="gallery-legend">Images on this page</legend>
        <p class="ctx-note">Mark each image that shows words which could be real text. Leave logos, brand names, pictures without words and text whose look is essential unmarked.</p>
        <ul class="gallery-list"></ul>
      </fieldset>
      <details class="ctx titles" hidden open>
        <summary class="titles-sum">Page titles</summary>
        <p class="titles-q"></p>
        <table class="ctx-table">
          <caption>Title and main heading of each page</caption>
          <thead><tr><th scope="col">Page</th><th scope="col">Title</th><th scope="col">Main heading</th></tr></thead>
          <tbody class="titles-rows"></tbody>
        </table>
        <p class="titles-more" hidden></p>
      </details>
      <details class="ctx outline" hidden open>
        <summary class="outline-sum">Heading outline</summary>
        <ul class="ctx-list outline-list"></ul>
        <p class="outline-more" hidden></p>
      </details>
      <details class="ctx labels" hidden open>
        <summary class="labels-sum">Labels</summary>
        <ul class="ctx-list label-list"></ul>
        <p class="labels-more" hidden></p>
      </details>
      <details class="ctx speech" hidden open>
        <summary class="speech-sum">Screen reader</summary>
        <p class="ctx-note speech-note"></p>
        <p class="speech-confirmed" hidden></p>
        <div class="speech-real" hidden>
          <p class="speech-h" id="cr-speech-real"></p>
          <ol class="ctx-list speech-real-lines" aria-labelledby="cr-speech-real"></ol>
          <p class="ctx-note speech-real-lines-more" hidden></p>
        </div>
        <div class="speech-said" hidden>
          <p class="speech-h" id="cr-speech-said">What it says:</p>
          <ol class="ctx-list speech-lines" aria-labelledby="cr-speech-said"></ol>
          <p class="ctx-note speech-lines-more" hidden></p>
        </div>
        <div class="speech-order" hidden>
          <p class="speech-h" id="cr-speech-read">Read in this order:</p>
          <ol class="ctx-list speech-read" aria-labelledby="cr-speech-read"></ol>
          <p class="ctx-note speech-read-more" hidden></p>
          <p class="speech-h" id="cr-speech-shown">Shown in this order:</p>
          <ol class="ctx-list speech-shown" aria-labelledby="cr-speech-shown"></ol>
          <p class="ctx-note speech-shown-more" hidden></p>
        </div>
        <div class="speech-landmarks" hidden>
          <p class="speech-h" id="cr-speech-lm">Landmarks, in page order:</p>
          <ol class="ctx-list speech-lm" aria-labelledby="cr-speech-lm"></ol>
          <p class="ctx-note speech-lm-more" hidden></p>
        </div>
        <div class="speech-ax" hidden>
          <p class="speech-h">Accessibility tree:</p>
          <pre class="speech-tree"></pre>
        </div>
      </details>
      <p class="warn" hidden></p>
      <p><strong>Element:</strong> <code class="sel"></code></p>
      <p class="path-note" hidden></p>
      <div class="order" hidden>
        <p class="order-note"></p>
        <label class="radio"><input type="checkbox" id="cr-order" checked> Show the reading order numbers on the page</label>
      </div>
      <p class="saved" hidden></p>
      <div class="more reopen-box" hidden>
        <button type="button" data-act="reopen">Ask again</button>
      </div>
      <p class="earlier" hidden></p>
      <div class="group" hidden>
        <p class="group-count"></p>
        <fieldset class="group-modes">
          <legend>Apply your verdict to</legend>
          <label class="radio"><input type="radio" name="cr-mode" value="all"> <span class="mode-text"></span></label>
          <label class="radio"><input type="radio" name="cr-mode" value="spot-check"> <span class="mode-text"></span></label>
          <label class="radio"><input type="radio" name="cr-mode" value="one-by-one"> <span class="mode-text"></span></label>
        </fieldset>
      </div>
      <label for="cr-note">Note (optional)</label>
      <textarea id="cr-note" rows="2" aria-keyshortcuts="Alt+Shift+N"></textarea>
      <div class="actions" role="group" aria-label="Verdict">
        <button type="button" class="primary" data-act="confirmed" aria-keyshortcuts="Alt+Shift+A">Agree</button>
        <button type="button" class="danger" data-act="rejected" aria-keyshortcuts="Alt+Shift+D">Disagree</button>
        <button type="button" class="primary" data-act="gallery-save" aria-keyshortcuts="Alt+Shift+A" hidden>Save answers</button>
        <button type="button" data-act="skipped" aria-keyshortcuts="Alt+Shift+S">Skip</button>
      </div>
      <p class="keys">Keys: A, D or S in this panel; Alt+Shift+A, D or S anywhere.</p>
      <div class="more">
        <button type="button" data-act="back" aria-keyshortcuts="Alt+Shift+B">Previous</button>
        <button type="button" data-act="manual" aria-keyshortcuts="Alt+Shift+M">New issue</button>
        <button type="button" data-act="move" aria-keyshortcuts="Alt+Shift+O">Move panel</button>
        <button type="button" data-act="finish">Finish</button>
      </div>
      <details><summary>Keyboard shortcuts</summary><ul>
        <li>Read the focused element with the virtual screen reader: Alt+Shift+R</li>
        <li>Agree: Alt+Shift+A (or A in this panel)</li>
        <li>Disagree: Alt+Shift+D (or D in this panel)</li>
        <li>Skip: Alt+Shift+S (or S in this panel)</li>
        <li>Previous item: Alt+Shift+B</li>
        <li>Note: Alt+Shift+N</li>
        <li>New issue on the focused element: Alt+Shift+M</li>
        <li>Move panel: Alt+Shift+O. Hide or show panel: Alt+Shift+H</li>
      </ul></details>
    </section>
    <section class="page-view" hidden aria-labelledby="cr-page-h">
      <h3 id="cr-page-h" tabindex="-1"></h3>
      <p class="notice page-notice" hidden></p>
      <p><strong>Page:</strong> <code class="page-url"></code></p>
      <p class="page-why"></p>
      <p class="page-template"></p>
      <p class="page-found"></p>
      <p class="question">Check what the scan can't judge on this page: read it, use it with the keyboard and zoom in. Log each barrier with New issue. Have you reviewed this page?</p>
      <p class="warn page-warn" hidden></p>
      <p class="saved page-saved" hidden></p>
      <details class="ctx sample-list">
        <summary class="sample-sum">The sample</summary>
        <table class="ctx-table">
          <caption>Sampled pages in review order, with their template</caption>
          <thead><tr><th scope="col">Page</th><th scope="col">Template</th><th scope="col">Status</th></tr></thead>
          <tbody class="sample-rows"></tbody>
        </table>
        <p class="sample-more" hidden></p>
      </details>
      <label for="cr-pnote">Note on this page (optional)</label>
      <textarea id="cr-pnote" rows="2" aria-keyshortcuts="Alt+Shift+N"></textarea>
      <div class="actions" role="group" aria-label="This page">
        <button type="button" class="primary" data-act="page-reviewed" aria-keyshortcuts="Alt+Shift+A">Page reviewed</button>
        <button type="button" data-act="page-skipped" aria-keyshortcuts="Alt+Shift+S">Not now</button>
      </div>
      <p class="keys">Keys: A or S in this panel; Alt+Shift+A or S anywhere.</p>
      <div class="more">
        <button type="button" data-act="back" aria-keyshortcuts="Alt+Shift+B">Previous</button>
        <button type="button" data-act="manual" aria-keyshortcuts="Alt+Shift+M">New issue</button>
        <button type="button" data-act="move" aria-keyshortcuts="Alt+Shift+O">Move panel</button>
        <button type="button" data-act="finish">Finish</button>
      </div>
    </section>
    <section class="manual-view" hidden aria-labelledby="cr-manual-h">
      <h3 id="cr-manual-h" tabindex="-1">New issue</h3>
      <p class="picked-text">No element chosen yet.</p>
      <p class="capture-note">Saved with the issue: a screenshot of the element and of the page, its accessibility tree, and your keyboard path to it if you reached it with Tab.</p>
      <div class="more">
        <button type="button" data-act="pick">Choose element on page</button>
        <button type="button" data-act="use-focused">Use last focused element</button>
      </div>
      <label for="cr-sc">WCAG success criterion</label>
      <select id="cr-sc"></select>
      <label for="cr-mnote">What is wrong (required)</label>
      <textarea id="cr-mnote" rows="3" aria-describedby="cr-merr"></textarea>
      <p id="cr-merr" class="error" hidden></p>
      <div class="actions">
        <button type="button" class="primary" data-act="save-manual">Save issue</button>
        <button type="button" data-act="cancel-manual">Cancel</button>
      </div>
    </section>
    <details class="ctx read">
      <summary>Virtual screen reader</summary>
      <p class="ctx-note">Reads the element you last moved focus to on the page (in a new issue, the element you chose) with Clear A11Y's virtual screen reader: an offline model, not a real screen reader. It reads the page from the top, so it can take a few seconds. Shortcut: Alt+Shift+R.</p>
      <div class="more">
        <button type="button" data-act="read" aria-keyshortcuts="Alt+Shift+R">Read element</button>
      </div>
      <p class="read-msg" hidden></p>
      <div class="read-out" hidden>
        <p class="ctx-note read-note"></p>
        <p class="speech-h" id="cr-read-for"></p>
        <ol class="ctx-list read-lines" aria-labelledby="cr-read-for"></ol>
        <p class="ctx-note read-lines-more" hidden></p>
      </div>
    </details>
  </div>
  <p class="status" role="status"></p>
</aside>`;

  const times = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const VERDICT_WORD = { confirmed: 'Agreed', rejected: 'Disagreed' };
  /** One sentence about the item's group: how often the problem appears, and this item's part. */
  const describeGroup = (it: OverlayItem): string => {
    const g = it.group;
    if (!g) return '';
    const where = `${times(g.instances, 'time', 'times')} on ${times(g.pages, 'page', 'pages')}`;
    if (g.role === 'representative') return `This problem appears ${where}.`;
    if (g.role === 'spot-check') {
      const n = g.check ? ` ${g.check.n} of ${g.check.of}` : '';
      const was = g.groupVerdict ? ` The group was marked ${VERDICT_WORD[g.groupVerdict]}.` : '';
      return `Spot-check${n}: this problem appears ${where}.${was} Is it the same here?`;
    }
    return `This problem appears ${where}; you are judging each one.`;
  };
  const modeLabel = (mode: GroupMode, instances: number): string =>
    mode === 'all'
      ? `All ${instances} instances`
      : mode === 'spot-check'
        ? `All ${instances}, then spot-check 2 of them`
        : 'This one only; judge the others one by one';

  /** An element with optional class and text (page text only ever goes in as text). */
  const make = (tag: string, cls = '', value = ''): HTMLElement => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (value) el.textContent = value;
    return el;
  };
  const clear = (el: Element | null) => {
    while (el?.firstChild) el.firstChild.remove();
  };
  const moreText = (el: HTMLElement | null, n: number, what: string) => {
    if (!el) return;
    el.hidden = n <= 0;
    el.textContent = n > 0 ? `${n} more ${what}.` : '';
  };

  /** 2.4.2 items: every page's title next to its main heading (#203 item 5). */
  const renderTitles = (it: OverlayItem) => {
    const box = q('.titles');
    const t = it.titles;
    if (box) box.hidden = !t?.rows.length;
    const body = q('.titles-rows');
    clear(body);
    if (!t?.rows.length || !body) return;
    const total = t.rows.length + t.more;
    text('.titles-sum', `Page titles (${times(total, 'page view', 'page views')})`);
    text('.titles-q', t.question);
    for (const r of t.rows) {
      const tr = make('tr', r.current ? 'here' : '');
      const page = make('th', '', r.page);
      page.setAttribute('scope', 'row');
      if (r.state !== 'default') page.appendChild(make('span', 'ctx-note', `State: ${r.state}`));
      if (r.current) page.appendChild(make('span', 'ctx-note', 'This page'));
      const title = make('td', '', r.title || '(no title)');
      if (r.sharedWith > 0) {
        title.appendChild(
          make(
            'span',
            'ctx-note',
            `Same title as ${times(r.sharedWith, 'other page', 'other pages')}`,
          ),
        );
      }
      const heading = make(
        'td',
        '',
        r.heading ?? (r.source === 'review' ? 'No main heading' : 'Not read yet'),
      );
      tr.append(page, title, heading);
      body.appendChild(tr);
    }
    moreText(q('.titles-more'), t.more, 'page views, listed in the audit report');
  };

  /** Heading outline questions: the outline with the start of each section (#202 item 4). */
  const renderOutline = (it: OverlayItem) => {
    const box = q('.outline');
    const o = it.outline;
    if (box) box.hidden = !o?.sections.length;
    const list = q('.outline-list');
    clear(list);
    if (!o?.sections.length || !list) return;
    text(
      '.outline-sum',
      `Heading outline (${times(o.sections.length + o.more, 'heading', 'headings')})`,
    );
    for (const s of o.sections) {
      const li = make('li', s.notes.length ? 'flagged' : '');
      li.style.marginLeft = `${Math.min(5, Math.max(0, s.level - 1)) * 12}px`;
      li.append(
        make('span', 'lvl', `h${s.level}`),
        document.createTextNode(` ${s.heading || '(empty)'}`),
      );
      for (const n of s.notes) li.appendChild(make('span', 'flag', n));
      if (s.lead) li.appendChild(make('span', 'ctx-note', `Section starts: ${s.lead}`));
      list.appendChild(li);
    }
    moreText(q('.outline-more'), o.more, "headings, listed in the finding's evidence");
  };

  /** Label questions: the labels of the form the field is in, read on this page (#202 item 4). */
  const renderLabels = (it: OverlayItem) => {
    const box = q('.labels');
    const l = it.labels;
    if (box) box.hidden = !l?.fields.length;
    const list = q('.label-list');
    clear(list);
    if (!l?.fields.length || !list) return;
    const n = times(l.fields.length + l.more, 'field', 'fields');
    text(
      '.labels-sum',
      l.scope === 'form' ? `Labels in this form (${n})` : `Labels on this page (${n})`,
    );
    for (const f of l.fields) {
      const li = make('li', f.flagged ? 'flagged' : '');
      li.append(make('strong', '', f.label || '(no label)'), document.createTextNode(` ${f.kind}`));
      if (f.group) li.appendChild(make('span', 'ctx-note', `In the group "${f.group}"`));
      if (f.flagged) li.appendChild(make('span', 'flag', 'This question is about this field'));
      list.appendChild(li);
    }
    moreText(q('.labels-more'), l.more, 'fields, not listed here');
  };

  /** Images-of-text questions: every candidate on the page, one checkbox each (#210 item 5). */
  const renderGallery = (it: OverlayItem) => {
    const box = q('.gallery');
    const g = it.gallery;
    if (box) box.hidden = !g;
    const list = q('.gallery-list');
    clear(list);
    if (!g || !list) return;
    const total = g.images.length;
    text('.gallery-legend', `Images on this page (${total})`);
    for (const img of g.images) {
      // The first image is the one highlighted when the gallery opens.
      const li = make('li', img.n === 1 ? 'gal-item on' : 'gal-item');
      li.dataset['n'] = String(img.n);
      const caption = `Image ${img.n} of ${total}. ${img.caption}`;
      const crop = img.crop?.startsWith('data:image/') ? img.crop : undefined;
      if (crop) {
        // The caption says what the image is; the crop shows it. Only our own data: URI goes in.
        const fig = make('figure', 'gal-fig');
        const pic = document.createElement('img');
        pic.className = 'gal-crop';
        pic.alt = '';
        pic.src = crop;
        fig.append(pic, make('figcaption', '', caption));
        li.appendChild(fig);
      } else {
        li.appendChild(make('p', 'gal-caption', caption));
      }
      const none = make(
        'p',
        'ctx-note gal-nocrop',
        'No crop of this image could be shown here. Use Show on page to see it.',
      );
      none.hidden = !!crop;
      li.appendChild(none);
      if (img.answered) li.appendChild(make('p', 'ctx-note', img.answered));
      const label = make('label', 'radio');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.name = 'cr-gallery';
      check.value = img.findingId;
      check.checked = img.marked;
      label.append(check, document.createTextNode(` Image ${img.n} could be real text`));
      li.appendChild(label);
      const row = make('div', 'more');
      const show = make('button', '', `Show image ${img.n} on the page`);
      show.setAttribute('type', 'button');
      show.dataset['act'] = 'gallery-show';
      show.dataset['n'] = String(img.n);
      row.appendChild(show);
      li.appendChild(row);
      list.appendChild(li);
    }
    galleryCount();
  };
  /** The save button says how many images are marked. */
  const galleryCount = () => {
    const g = item?.gallery;
    if (!g) return;
    const marked = root?.querySelectorAll('input[name=cr-gallery]:checked').length ?? 0;
    text(
      '[data-act=gallery-save]',
      g.images.length === 1
        ? marked
          ? 'Save: it could be real text'
          : 'Save: not real text'
        : `Save answers (${marked} of ${g.images.length} marked)`,
    );
  };
  /** Highlights gallery image `n` on the page and scrolls to it. */
  const showGalleryImage = (n: number) => {
    const img = item?.gallery?.images.find((i) => i.n === n);
    if (!img) return;
    target = find(img.selector);
    root?.querySelectorAll('.gal-item').forEach((li) => {
      li.classList.toggle('on', (li as HTMLElement).dataset['n'] === String(n));
    });
    if (target && typeof (target as HTMLElement).scrollIntoView === 'function') {
      target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    }
    announce(
      target
        ? `Image ${n} is highlighted on the page.`
        : `Image ${n} was not found on the page in this state.`,
    );
    placeFresh = true;
    schedule();
  };

  /** A list of strings, with the count of those left out; returns whether it has any. */
  const fillList = (
    sel: string,
    list: { items: string[]; more: number } | undefined,
    more: string,
  ): boolean => {
    const el = q(sel);
    clear(el);
    moreText(q(`${sel}-more`), list?.items.length ? list.more : 0, more);
    if (!el || !list?.items.length) return false;
    for (const t of list.items) el.appendChild(make('li', '', t));
    return true;
  };
  const showPart = (sel: string, on: boolean) => {
    const el = q(sel);
    if (el) el.hidden = !on;
  };

  /** What a screen reader would say, from the finding's evidence (#182 item 3). */
  const renderScreenReader = (it: OverlayItem) => {
    const s = it.screenReader;
    showPart('.speech', !!s);
    text(
      '.speech-sum',
      s?.source === 'virtual' || s?.source === 'logged'
        ? 'Screen reader (virtual)'
        : 'Screen reader',
    );
    text('.speech-note', s?.note ?? '');
    const confirmed = q('.speech-confirmed');
    if (confirmed) {
      confirmed.hidden = !s?.confirmed;
      confirmed.textContent = s?.confirmed ?? '';
    }
    const kept = "in the finding's evidence";
    // What the real screen reader said (ADR 0015, #398): its own list, apart from the virtual one.
    text('#cr-speech-real', s?.confirmedSpeechLabel ? `${s.confirmedSpeechLabel}:` : '');
    const real = s?.confirmedSpeechLabel ? s.confirmedSpeech : undefined;
    showPart('.speech-real', fillList('.speech-real-lines', real, `lines, ${kept}`));
    showPart('.speech-said', fillList('.speech-lines', s?.speech, `lines, ${kept}`));
    const read = fillList('.speech-read', s?.order?.read, `items, ${kept}`);
    const shown = fillList('.speech-shown', s?.order?.shown, `items, ${kept}`);
    showPart('.speech-order', read && shown);
    showPart('.speech-landmarks', fillList('.speech-lm', s?.landmarks, `landmarks, ${kept}`));
    showPart('.speech-ax', !!s?.axTree);
    text('.speech-tree', s?.axTree ?? '');
  };

  const inOverlay = (e: Event) => !!host && e.composedPath().includes(host);
  const text = (sel: string, value: string) => {
    const el = q(sel);
    if (el) el.textContent = value;
  };
  /**
   * Live-region messages. `item` announcements (the new item) go to a visually hidden region;
   * action feedback ("Saved a new issue") also shows in the panel. The other region is cleared so
   * stale text never lingers on screen.
   */
  const announce = (value: string, kind: 'action' | 'item' = 'action') => {
    const el = q(kind === 'item' ? '.item-status' : '.status');
    const other = q(kind === 'item' ? '.status' : '.item-status');
    if (other) other.textContent = '';
    if (!el) return;
    el.textContent = '';
    // A fresh text node so screen readers announce repeats too.
    window.setTimeout(() => {
      if (el) el.textContent = value;
    }, 50);
  };

  const find = (selector: string): Element | null => {
    try {
      return document.querySelector(selector);
    } catch {
      return null;
    }
  };

  /** `<a> "Trail Shop"`: an element's tag and a short label, for the panel (set as text). */
  const elLabel = (el: Element): string => {
    const tag = el.tagName.toLowerCase();
    const label = (
      el.getAttribute('aria-label') ||
      (el as HTMLElement).innerText ||
      el.getAttribute('alt') ||
      el.getAttribute('title') ||
      ''
    )
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60);
    return `<${tag}>${label ? ` "${label}"` : ''}`;
  };
  const describeEl = (el: Element | null): string =>
    el ? `Element: ${elLabel(el)}` : 'No element chosen yet.';

  const placeBox = (box: HTMLElement, el: Element | null) => {
    if (!el || !el.isConnected) {
      box.hidden = true;
      return;
    }
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    box.style.left = `${r.left - 10}px`;
    box.style.top = `${r.top - 10}px`;
    box.style.width = `${r.width + 20}px`;
    box.style.height = `${r.height + 20}px`;
  };

  const SVG = 'http://www.w3.org/2000/svg';
  /**
   * Draws the focus path: lines in an SVG, numbered badges as positioned elements whose number is
   * CSS generated content (decorative and aria-hidden; the panel describes the path in text).
   */
  /** Centres of the focus path badges drawn last, in viewport coordinates. */
  let pathPoints: { x: number; y: number }[] = [];
  const drawPath = (stops: readonly OverlayFocusStop[] | undefined) => {
    let layer = q('.path-layer');
    if (!stops?.length) {
      pathPoints = [];
      layer?.remove();
      return;
    }
    if (!layer) {
      layer = document.createElement('div');
      layer.className = 'path-layer';
      layer.setAttribute('aria-hidden', 'true');
      root?.insertBefore(layer, root.querySelector('.panel'));
    }
    const points = stops.slice(0, 80).map((s) => {
      const el = find(s.selector);
      const r = el?.getBoundingClientRect();
      if (r && (r.width || r.height)) {
        return { s, x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }
      if (s.rect) {
        return {
          s,
          x: s.rect.x - window.scrollX + s.rect.width / 2,
          y: s.rect.y - window.scrollY + s.rect.height / 2,
        };
      }
      return null;
    });
    pathPoints = points.flatMap((p) => (p ? [{ x: p.x, y: p.y }] : []));
    while (layer.firstChild) layer.firstChild.remove();
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('class', 'path');
    svg.setAttribute('focusable', 'false');
    svg.setAttribute('width', String(window.innerWidth));
    svg.setAttribute('height', String(window.innerHeight));
    layer.appendChild(svg);
    let prev: { x: number; y: number } | null = null;
    for (const p of points) {
      if (!p) continue;
      if (prev) {
        const line = document.createElementNS(SVG, 'line');
        line.setAttribute('x1', String(prev.x));
        line.setAttribute('y1', String(prev.y));
        line.setAttribute('x2', String(p.x));
        line.setAttribute('y2', String(p.y));
        line.setAttribute('stroke', p.s.backward ? '#b3261e' : '#0b4dbd');
        line.setAttribute('stroke-width', p.s.backward ? '4' : '2.5');
        if (p.s.backward) line.setAttribute('stroke-dasharray', '8 5');
        svg.appendChild(line);
      }
      prev = p;
    }
    for (const p of points) {
      if (!p) continue;
      const badge = document.createElement('div');
      badge.className = p.s.backward ? 'stop back' : 'stop';
      badge.dataset['n'] = String(p.s.index + 1);
      badge.style.left = `${p.x - 12}px`;
      badge.style.top = `${p.y - 12}px`;
      layer.appendChild(badge);
    }
  };

  /**
   * Draws the reading order (#199 item 6): a dashed box around each item and its number at the
   * box's top left corner, from the boxes the scan recorded in page coordinates, so they follow
   * scrolling. Decorative and aria-hidden like the focus path: the panel says what they mean, and
   * the screen reader block lists both orders as text.
   */
  /** Centres of the reading-order numbers drawn last, in viewport coordinates. */
  let orderPoints: { x: number; y: number }[] = [];
  const drawOrder = (boxes: readonly OverlayOrderBox[] | undefined) => {
    let layer = q('.order-layer');
    if (!boxes?.length) {
      orderPoints = [];
      layer?.remove();
      return;
    }
    if (!layer) {
      layer = document.createElement('div');
      layer.className = 'order-layer';
      layer.setAttribute('aria-hidden', 'true');
      root?.insertBefore(layer, root.querySelector('.panel'));
    }
    while (layer.firstChild) layer.firstChild.remove();
    const points: { x: number; y: number }[] = [];
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    for (const b of boxes.slice(0, 30)) {
      const left = b.x - window.scrollX;
      const top = b.y - window.scrollY;
      // Off screen: nothing to draw until it is scrolled into view.
      if (left >= vw || top >= vh || left + b.width <= 0 || top + b.height <= 0) continue;
      const box = document.createElement('div');
      box.className = 'order-box';
      box.style.left = `${left}px`;
      box.style.top = `${top}px`;
      box.style.width = `${b.width}px`;
      box.style.height = `${b.height}px`;
      layer.appendChild(box);
      const x = Math.min(Math.max(left, 0), vw - 24);
      const y = Math.min(Math.max(top, 0), vh - 24);
      const badge = document.createElement('div');
      badge.className = 'stop order';
      badge.dataset['n'] = String(b.n);
      badge.style.left = `${x}px`;
      badge.style.top = `${y}px`;
      layer.appendChild(badge);
      points.push({ x: x + 12, y: y + 12 });
    }
    orderPoints = points;
  };

  const autoCorner = (): 'br' | 'bl' | 'tr' | 'tl' => {
    const r = target?.getBoundingClientRect();
    if (!r) return 'br';
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const right = cx < window.innerWidth / 2;
    const bottom = cy < window.innerHeight / 2;
    return `${bottom ? 'b' : 't'}${right ? 'r' : 'l'}` as 'br' | 'bl' | 'tr' | 'tl';
  };

  type Corner = 'br' | 'bl' | 'tr' | 'tl';
  const CORNERS: Corner[] = ['br', 'bl', 'tl', 'tr'];
  const MARGIN = 8;
  const overlaps = (
    a: { left: number; top: number; right: number; bottom: number },
    b: DOMRect | undefined,
  ) =>
    !!b &&
    (b.width > 0 || b.height > 0) &&
    a.left < b.right &&
    a.right > b.left &&
    a.top < b.bottom &&
    a.bottom > b.top;

  /** The page element that has keyboard focus now, if any (not the overlay, not the body). */
  const focusedPageElement = (): Element | null => {
    const active = document.activeElement;
    if (!active || active === host || active === document.body) return null;
    return active === document.documentElement ? null : active;
  };

  /**
   * Where the panel sits. It stays put, so it never jumps while the tester works in it, except:
   * for a new item, a new view, Move panel or a window resize it goes to the preferred corner (the
   * tester's choice, else the one farthest from the item); and whenever it would cover the page
   * element that has keyboard focus, it moves to the first corner that doesn't, so the overlay
   * never hides focus on the page (WCAG 2.4.11). That check runs right away on every focus change.
   */
  let placeFresh = true;
  const placePanel = () => {
    const panel = q('.panel');
    if (!panel) return;
    const w = panel.offsetWidth;
    const h = panel.offsetHeight;
    const rectAt = (c: Corner) => {
      const left = c[1] === 'l' ? MARGIN : window.innerWidth - MARGIN - w;
      const top = c[0] === 't' ? MARGIN : window.innerHeight - MARGIN - h;
      return { left, top, right: left + w, bottom: top + h };
    };
    const focused = focusedPageElement()?.getBoundingClientRect();
    const shown = panel.dataset['corner'] as Corner | undefined;
    if (!placeFresh && shown && !overlaps(rectAt(shown), focused)) return;
    placeFresh = false;
    const preferred = corner ?? autoCorner();
    const current = (view === 'manual' ? picked : target)?.getBoundingClientRect();
    const start = CORNERS.indexOf(preferred);
    let best: Corner = preferred;
    let bestScore = Number.POSITIVE_INFINITY;
    for (let i = 0; i < CORNERS.length; i++) {
      const c = CORNERS[(start + i) % CORNERS.length] as Corner;
      const rect = rectAt(c);
      // Never cover page focus; then avoid the item; then as few focus path stops as possible.
      const stopsCovered = [...pathPoints, ...orderPoints].filter(
        (p) =>
          p.x + 12 > rect.left &&
          p.x - 12 < rect.right &&
          p.y + 12 > rect.top &&
          p.y - 12 < rect.bottom,
      ).length;
      const score =
        (overlaps(rect, focused) ? 1000 : 0) + (overlaps(rect, current) ? 100 : 0) + stopsCovered;
      if (score < bestScore) {
        best = c;
        bestScore = score;
      }
      if (score === 0) break;
    }
    if (panel.dataset['corner'] !== best) panel.dataset['corner'] = best;
  };

  const tick = () => {
    frame = 0;
    if (!root) return;
    const box = q('.hl');
    if (box) {
      if (picking) {
        box.classList.add('pick');
      } else {
        box.classList.remove('pick');
        placeBox(box, view === 'manual' ? picked : target);
      }
    }
    if (item?.focusPath?.length && view === 'item') drawPath(item.focusPath);
    else drawPath(undefined);
    drawOrder(
      item?.readingOrder && orderShown && view === 'item' ? item.readingOrder.boxes : undefined,
    );
    placePanel();
  };
  const schedule = () => {
    if (!frame) frame = window.requestAnimationFrame(tick);
  };

  const setBusy = (value: boolean) => {
    busy = value;
    root
      ?.querySelectorAll('.item-view button[data-act], .page-view button[data-act]')
      .forEach((b) => {
        if (value) b.setAttribute('aria-disabled', 'true');
        else b.removeAttribute('aria-disabled');
      });
  };

  /**
   * The virtual screen reader reading (#398). The button stays focusable while a reading runs
   * (aria-disabled, not disabled), so focus is never lost.
   */
  const setReading = (el: Element | null) => {
    readEl = el;
    const btn = q('[data-act=read]');
    if (el) btn?.setAttribute('aria-disabled', 'true');
    else btn?.removeAttribute('aria-disabled');
  };
  /** Clears the last reading: a new item or page is on screen. */
  const resetReading = () => {
    setReading(null);
    readLabel = '';
    showPart('.read-msg', false);
    text('.read-msg', '');
    showPart('.read-out', false);
    fillList('.read-lines', undefined, '');
  };
  const readMessage = (value: string) => {
    text('.read-msg', value);
    showPart('.read-msg', !!value);
  };
  /** Asks Node to read the focused or chosen element; the answer comes in `showReading`. */
  const startReading = () => {
    const details = q<HTMLDetailsElement>('.read');
    if (details) details.open = true;
    if (readEl) {
      announce('Still reading. This can take a few seconds.');
      return;
    }
    const focused = lastPageFocus?.isConnected ? lastPageFocus : null;
    const el = view === 'manual' ? picked : (focused ?? target);
    if (!el?.isConnected) {
      const none =
        'No element to read. Move focus to an element on the page with Tab, or choose one for a new issue, then read again.';
      showPart('.read-out', false);
      readMessage(none);
      announce(none);
      return;
    }
    readLabel = elLabel(el);
    setReading(el);
    showPart('.read-out', false);
    readMessage(`Reading ${readLabel}. This can take a few seconds.`);
    announce(`Reading ${readLabel} with the virtual screen reader.`);
    send({ type: 'read' });
  };

  const showView = (next: 'item' | 'manual' | 'page', focus: boolean) => {
    view = next;
    const itemView = q('.item-view');
    const pageView = q('.page-view');
    const manualView = q('.manual-view');
    if (itemView) itemView.hidden = next !== 'item';
    if (pageView) pageView.hidden = next !== 'page';
    if (manualView) manualView.hidden = next !== 'manual';
    if (focus) q(next === 'manual' ? '#cr-manual-h' : '#cr-title')?.focus();
    placeFresh = true;
    schedule();
  };

  const openManual = (el: Element | null) => {
    picked = el;
    text('.picked-text', describeEl(el));
    const err = q('#cr-merr');
    if (err) err.hidden = true;
    showView('manual', true);
  };

  const stopPicking = (chosen: Element | null) => {
    picking = false;
    document.removeEventListener('mousemove', onPickMove, true);
    document.removeEventListener('click', onPickClick, true);
    for (const t of ['mousedown', 'mouseup', 'pointerdown', 'pointerup']) {
      document.removeEventListener(t, swallow, true);
    }
    if (chosen) picked = chosen;
    text('.picked-text', describeEl(picked));
    announce(chosen ? `Chosen. ${describeEl(chosen)}` : 'Choosing cancelled.');
    q<HTMLButtonElement>('[data-act=pick]')?.focus();
    schedule();
  };
  const swallow = (e: Event) => {
    if (inOverlay(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const onPickMove = (e: MouseEvent) => {
    if (inOverlay(e)) return;
    const box = q('.hl');
    const el = e.target instanceof Element ? e.target : null;
    if (box) placeBox(box, el);
  };
  const onPickClick = (e: MouseEvent) => {
    if (inOverlay(e) || !e.isTrusted) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    stopPicking(e.target instanceof Element ? e.target : null);
  };
  const startPicking = () => {
    picking = true;
    document.addEventListener('mousemove', onPickMove, true);
    document.addEventListener('click', onPickClick, true);
    for (const t of ['mousedown', 'mouseup', 'pointerdown', 'pointerup']) {
      document.addEventListener(t, swallow, true);
    }
    announce('Click the element on the page that has the issue. Press Escape to cancel.');
    schedule();
  };

  const act = (requested: string, fromPanel: boolean) => {
    if (!item && !stop) return;
    // At a page stop, the agree and skip keys mark the page; disagree means nothing there.
    let action = requested;
    if (view === 'page') {
      if (requested === 'confirmed') action = 'page-reviewed';
      else if (requested === 'skipped') action = 'page-skipped';
      else if (requested === 'rejected') return;
    }
    switch (action) {
      case 'page-reviewed':
      case 'page-skipped': {
        if (busy || view !== 'page' || !stop) return;
        const note = (q<HTMLTextAreaElement>('#cr-pnote')?.value ?? '').trim();
        refocus = fromPanel;
        setBusy(true);
        const status = action === 'page-reviewed' ? 'reviewed' : 'skipped';
        announce(status === 'reviewed' ? 'Page marked reviewed. Saving.' : 'Moving on. Saving.');
        send({ type: 'page', url: stop.url, status, ...(note ? { note } : {}) });
        return;
      }
      case 'gallery-save': {
        if (busy || view !== 'item' || !item?.gallery) return;
        const note = (q<HTMLTextAreaElement>('#cr-note')?.value ?? '').trim();
        const marked = [
          ...(root?.querySelectorAll<HTMLInputElement>('input[name=cr-gallery]:checked') ?? []),
        ].map((b) => b.value);
        refocus = fromPanel;
        setBusy(true);
        announce(`${marked.length} of ${item.gallery.images.length} marked. Saving.`);
        send({
          type: 'gallery',
          findingId: item.findingId,
          marked,
          ...(note ? { note } : {}),
        });
        return;
      }
      case 'confirmed':
      case 'rejected':
      case 'skipped': {
        if (busy || view !== 'item' || !item) return;
        // A gallery is answered with its checkboxes: A saves them, D means nothing there.
        if (item.gallery && action !== 'skipped') {
          if (action === 'confirmed') act('gallery-save', fromPanel);
          return;
        }
        const note = (q<HTMLTextAreaElement>('#cr-note')?.value ?? '').trim();
        refocus = fromPanel;
        setBusy(true);
        announce(
          action === 'confirmed'
            ? 'Agreed. Saving.'
            : action === 'rejected'
              ? 'Disagreed. Saving.'
              : 'Skipped. Saving.',
        );
        const mode =
          item.group?.role === 'representative'
            ? (root?.querySelector<HTMLInputElement>('input[name=cr-mode]:checked')?.value as
                GroupMode | undefined)
            : undefined;
        send({
          type: 'verdict',
          findingId: item.findingId,
          verdict: action,
          ...(note ? { note } : {}),
          ...(mode ? { mode } : {}),
        });
        return;
      }
      case 'reopen':
        if (busy || view !== 'item' || !item?.reopen) return;
        refocus = fromPanel;
        setBusy(true);
        announce('Asking again. Saving.');
        send({ type: 'reopen', findingId: item.findingId });
        return;
      case 'back':
        if (busy || view === 'manual') return;
        refocus = fromPanel;
        setBusy(true);
        send({ type: 'back' });
        return;
      case 'finish':
        if (busy) return;
        setBusy(true);
        announce('Finishing the review.');
        send({ type: 'finish' });
        return;
      case 'note':
        showView(base, false);
        q(base === 'page' ? '#cr-pnote' : '#cr-note')?.focus();
        return;
      case 'manual':
        openManual(lastPageFocus);
        return;
      case 'move': {
        const order: ('br' | 'bl' | 'tl' | 'tr')[] = ['br', 'bl', 'tl', 'tr'];
        const shown = q('.panel')?.dataset['corner'] as Corner | undefined;
        const now = shown ?? corner ?? autoCorner();
        corner = order[(order.indexOf(now) + 1) % order.length] ?? 'br';
        const names = { br: 'bottom right', bl: 'bottom left', tl: 'top left', tr: 'top right' };
        announce(`Panel moved to the ${names[corner]}.`);
        placeFresh = true;
        schedule();
        return;
      }
      case 'collapse': {
        const body = q('#cr-body');
        const btn = q('[data-act=collapse]');
        if (!body || !btn) return;
        body.hidden = !body.hidden;
        btn.setAttribute('aria-expanded', String(!body.hidden));
        btn.textContent = body.hidden ? 'Show' : 'Hide';
        return;
      }
      case 'pick':
        startPicking();
        return;
      case 'read':
        startReading();
        return;
      case 'use-focused':
        picked = lastPageFocus;
        text('.picked-text', describeEl(picked));
        announce(picked ? describeEl(picked) : 'No element on the page had focus yet.');
        schedule();
        return;
      case 'save-manual': {
        const note = (q<HTMLTextAreaElement>('#cr-mnote')?.value ?? '').trim();
        const sc = q<HTMLSelectElement>('#cr-sc')?.value ?? '';
        const err = q('#cr-merr');
        const noteEl = q('#cr-mnote');
        const problem = !picked
          ? 'Choose the element that has the issue first.'
          : !note
            ? 'Describe what is wrong before saving.'
            : '';
        if (problem) {
          if (err) {
            err.textContent = problem;
            err.hidden = false;
          }
          if (!note) noteEl?.setAttribute('aria-invalid', 'true');
          (note ? q('[data-act=pick]') : noteEl)?.focus();
          return;
        }
        noteEl?.removeAttribute('aria-invalid');
        if (err) err.hidden = true;
        send({ type: 'manual', sc, note });
        announce('Saving the new issue.');
        return;
      }
      case 'cancel-manual':
        picked = null;
        showView(base, true);
        announce('New issue cancelled.');
        return;
    }
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.isTrusted) lastInput = 'key';
    if (!e.isTrusted || !root) return;
    if (picking && e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      stopPicking(null);
      return;
    }
    const fromPanel = inOverlay(e);
    const inner = e.composedPath()[0];
    const typing =
      inner instanceof HTMLTextAreaElement ||
      inner instanceof HTMLSelectElement ||
      inner instanceof HTMLInputElement;
    let action: string | undefined;
    if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey) {
      action = (
        {
          KeyA: 'confirmed',
          KeyD: 'rejected',
          KeyS: 'skipped',
          KeyB: 'back',
          KeyN: 'note',
          KeyM: 'manual',
          KeyO: 'move',
          KeyH: 'collapse',
          KeyR: 'read',
        } as Record<string, string>
      )[e.code];
    } else if (
      fromPanel &&
      !typing &&
      view !== 'manual' &&
      !e.altKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.shiftKey
    ) {
      action = ({ KeyA: 'confirmed', KeyD: 'rejected', KeyS: 'skipped' } as Record<string, string>)[
        e.code
      ];
    }
    if (!action) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    act(action, fromPanel);
  };

  const onResize = () => {
    placeFresh = true;
    schedule();
  };

  /** A real click on the page starts a new focus trail. Clicks to choose an element don't. */
  const onPointerDown = (e: PointerEvent) => {
    if (!e.isTrusted || picking || inOverlay(e)) return;
    lastInput = 'pointer';
  };

  const onFocusIn = (e: FocusEvent) => {
    if (inOverlay(e)) return;
    const el = e.composedPath()[0];
    if (el instanceof Element) {
      lastPageFocus = el;
      const via = lastInput ?? 'other';
      if (via === 'pointer') {
        trail = [];
        trailVia = [];
        lastInput = null;
      }
      trail.push(el);
      trailVia.push(via);
      if (trail.length > TRAIL_MAX) {
        trail = trail.slice(-TRAIL_MAX);
        trailVia = trailVia.slice(-TRAIL_MAX);
      }
    }
    // Move out of the way before anything measures where focus is.
    placePanel();
  };

  const mount = () => {
    if (host) return;
    host = document.createElement(config.tag);
    root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = STYLE;
    const tpl = document.createElement('template');
    tpl.innerHTML = SKELETON;
    root.append(style, tpl.content);
    const select = q<HTMLSelectElement>('#cr-sc');
    for (const c of config.criteria) {
      const o = document.createElement('option');
      o.value = c.sc;
      o.textContent = `${c.sc} ${c.title} (${c.level})`;
      select?.appendChild(o);
    }
    root.addEventListener('click', (e) => {
      if (!e.isTrusted) return;
      const btn = (e.target as Element | null)?.closest?.('button[data-act]');
      const name = btn?.getAttribute('data-act');
      if (name === 'gallery-show') showGalleryImage(Number(btn?.getAttribute('data-n')));
      else if (name) act(name, true);
    });
    // A crop the page's security policy blocks: say so, and offer Show on page.
    root.addEventListener(
      'error',
      (e) => {
        const pic = e.target as Element | null;
        if (!(pic instanceof HTMLImageElement) || !pic.classList.contains('gal-crop')) return;
        const none = pic.closest('.gal-item')?.querySelector<HTMLElement>('.gal-nocrop');
        pic.remove();
        if (none) none.hidden = false;
      },
      true,
    );
    root.addEventListener('change', (e) => {
      const input = e.target as HTMLInputElement | null;
      if (e.isTrusted && input?.name === 'cr-gallery') {
        galleryCount();
        return;
      }
      if (!e.isTrusted || input?.id !== 'cr-order') return;
      orderShown = input.checked;
      schedule();
    });
    (document.body ?? document.documentElement).appendChild(host);
  };

  const api: OverlayApi = {
    show(next) {
      mount();
      item = next;
      stop = null;
      base = 'item';
      picked = null;
      if (picking) stopPicking(null);
      resetReading();
      target = find(next.selector);
      if (target && typeof (target as HTMLElement).scrollIntoView === 'function') {
        target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      }
      text('#cr-title', `Item ${next.position} of ${next.total}`);
      const tier = q('.tier');
      if (tier) {
        tier.textContent = next.tierLabel;
        tier.dataset['tier'] = next.tier;
      }
      text('.sc', next.criteria);
      text('.msg', next.message);
      const qEl = q('.question');
      if (qEl) qEl.hidden = !next.question;
      text('.qtext', next.question ?? '');
      renderTitles(next);
      renderOutline(next);
      renderLabels(next);
      renderGallery(next);
      renderScreenReader(next);
      const inGallery = !!next.gallery;
      root
        ?.querySelectorAll<HTMLElement>('[data-act=confirmed], [data-act=rejected]')
        .forEach((b) => {
          b.hidden = inGallery;
        });
      const save = q('[data-act=gallery-save]');
      if (save) save.hidden = !inGallery;
      text(
        '.item-view .keys',
        inGallery
          ? 'Keys: A saves your answers and S skips, in this panel; Alt+Shift+A or S anywhere.'
          : 'Keys: A, D or S in this panel; Alt+Shift+A, D or S anywhere.',
      );
      text('.sel', next.selector);
      const warnings = [
        next.stateNote ?? '',
        target
          ? ''
          : 'This element was not found on the page in this state. Judge from the description, or skip.',
      ].filter(Boolean);
      const warn = q('.warn');
      if (warn) {
        warn.hidden = !warnings.length;
        warn.textContent = warnings.join(' ');
      }
      const pathNote = q('.path-note');
      if (pathNote) {
        const stops = next.focusPath ?? [];
        const back = stops.filter((s) => s.backward).map((s) => s.index + 1);
        pathNote.hidden = !stops.length;
        pathNote.textContent = stops.length
          ? `Focus path: ${stops.length} numbered stops are drawn on the page${back.length ? `; focus jumps backward at stop ${back.join(', ')}` : ''}.`
          : '';
      }
      const order = q('.order');
      if (order) order.hidden = !next.readingOrder;
      text('.order-note', next.readingOrder?.text ?? '');
      const orderBox = q<HTMLInputElement>('#cr-order');
      if (orderBox) orderBox.checked = orderShown;
      const reopenBox = q('.reopen-box');
      if (reopenBox) reopenBox.hidden = !next.reopen;
      text('[data-act=reopen]', next.reopen === 'group' ? 'Ask the group again' : 'Ask again');
      const saved = q('.saved');
      if (saved) {
        const label = { confirmed: 'Agreed', rejected: 'Disagreed', skipped: 'Skipped' };
        saved.hidden = !next.verdict;
        saved.textContent = next.verdict
          ? next.gallery
            ? 'You answered this gallery. Change the marks and save again to change it.'
            : next.verdict.carried
              ? `${next.verdict.carried} Choose again to change it${next.reopen ? ', or ask again to answer it from scratch' : ''}.`
              : `Your earlier verdict: ${label[next.verdict.verdict]}. Choose again to change it.`
          : '';
      }
      const earlier = q('.earlier');
      if (earlier) {
        earlier.hidden = !next.earlier;
        earlier.textContent = next.earlier ?? '';
      }
      const notice = q('.notice');
      if (notice) {
        notice.hidden = !next.notice;
        notice.textContent = next.notice ?? '';
      }
      const groupText = describeGroup(next);
      const groupBox = q('.group');
      if (groupBox) groupBox.hidden = !next.group;
      text('.group-count', groupText);
      const modes = q('.group-modes');
      const g = next.group;
      if (modes) modes.hidden = g?.role !== 'representative';
      root?.querySelectorAll<HTMLInputElement>('input[name=cr-mode]').forEach((input) => {
        const value = input.value as GroupMode;
        const offered = !!g?.modes?.includes(value);
        const label = input.closest('label');
        if (label) label.hidden = !offered;
        input.disabled = !offered;
        input.checked = offered && value === (g?.mode ?? 'all');
        const words = label?.querySelector('.mode-text');
        if (words && g) words.textContent = modeLabel(value, g.instances);
      });
      const note = q<HTMLTextAreaElement>('#cr-note');
      if (note) note.value = next.verdict?.note ?? '';
      const mnote = q<HTMLTextAreaElement>('#cr-mnote');
      if (mnote) mnote.value = '';
      setBusy(false);
      const first = !shownOnce;
      shownOnce = true;
      showView('item', first || refocus);
      refocus = false;
      announce(
        `${next.notice ? `${next.notice} ` : ''}Item ${next.position} of ${next.total}, ${next.pending} left. ${groupText ? `${groupText} ` : ''}${next.tierLabel}, ${next.criteria}. ${next.message}${next.earlier ? ` ${next.earlier}` : ''}`,
        'item',
      );
      schedule();
    },
    status(value) {
      setBusy(false);
      announce(value);
    },
    showPage(next) {
      mount();
      item = null;
      stop = next;
      base = 'page';
      picked = null;
      if (picking) stopPicking(null);
      resetReading();
      target = null;
      text('#cr-title', `Item ${next.position} of ${next.total}`);
      text('#cr-page-h', `Sampled page ${next.n} of ${next.of}`);
      text('.page-url', next.page);
      text('.page-why', next.why);
      text('.page-template', next.template);
      text('.page-found', next.found);
      const warn = q('.page-warn');
      if (warn) {
        warn.hidden = !next.stateNote;
        warn.textContent = next.stateNote ?? '';
      }
      const saved = q('.page-saved');
      if (saved) {
        saved.hidden = !next.review;
        saved.textContent = next.review
          ? `You marked this page ${next.review.status === 'reviewed' ? 'reviewed' : 'not reviewed and moved on'}. Choose again to change it.`
          : '';
      }
      const notice = q('.page-notice');
      if (notice) {
        notice.hidden = !next.notice;
        notice.textContent = next.notice ?? '';
      }
      const rows = q('.sample-rows');
      clear(rows);
      for (const r of next.sample.rows) {
        const tr = make('tr', r.current ? 'here' : '');
        const page = make('th', '', r.page);
        page.setAttribute('scope', 'row');
        if (r.current) page.appendChild(make('span', 'ctx-note', 'This page'));
        tr.append(page, make('td', '', r.template), make('td', '', r.status));
        rows?.appendChild(tr);
      }
      const total = next.sample.rows.length + next.sample.more;
      text('.sample-sum', `The sample (${times(total, 'page', 'pages')})`);
      moreText(q('.sample-more'), next.sample.more, 'sampled pages, listed in the audit report');
      const note = q<HTMLTextAreaElement>('#cr-pnote');
      if (note) note.value = next.review?.note ?? '';
      const mnote = q<HTMLTextAreaElement>('#cr-mnote');
      if (mnote) mnote.value = '';
      setBusy(false);
      const first = !shownOnce;
      shownOnce = true;
      showView('page', first || refocus);
      refocus = false;
      announce(
        `${next.notice ? `${next.notice} ` : ''}Item ${next.position} of ${next.total}, ${next.pending} left. Sampled page ${next.n} of ${next.of}: ${next.page}. ${next.why} ${next.found} Check the rest of the page by hand, then mark it reviewed.`,
        'item',
      );
      schedule();
    },
    manualDone(value) {
      picked = null;
      showView(base, true);
      announce(value);
    },
    picked: () => picked,
    readTarget: () => readEl,
    showReading(reading: LiveReading) {
      if (!readEl) return;
      const label = readLabel;
      setReading(null);
      const has = fillList('.read-lines', reading.speech, 'lines, not shown');
      showPart('.read-out', has);
      text('.read-note', has ? (reading.note ?? '') : '');
      text('#cr-read-for', has ? `What it says around ${label}:` : '');
      readMessage(reading.message);
      announce(reading.message);
    },
    focusTrail(el) {
      const i = el ? trail.lastIndexOf(el) : -1;
      return { elements: trail.slice(0, i + 1), via: trailVia.slice(0, i + 1) };
    },
    capturing(on) {
      if (!host) return Promise.resolve();
      host.toggleAttribute('data-capturing', on);
      // Two frames: the hidden overlay is painted before the screenshot is taken. The timer covers
      // windows that don't paint (in the background), where animation frames never come.
      return new Promise<void>((resolve) => {
        window.setTimeout(resolve, 200);
        window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
      });
    },
    destroy() {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('focusin', onFocusIn, true);
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', onResize);
      if (frame) window.cancelAnimationFrame(frame);
      window.clearInterval(timer);
      host?.remove();
      host = null;
      root = null;
      item = null;
      stop = null;
      delete win[config.global];
    },
  };

  window.addEventListener('keydown', onKey, true);
  window.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('focusin', onFocusIn, true);
  window.addEventListener('scroll', schedule, true);
  window.addEventListener('resize', onResize);
  // Layout can move without scroll or resize (late content, animations): re-place now and then.
  timer = window.setInterval(() => {
    if (item || stop) schedule();
  }, 400);
  Object.defineProperty(win, config.global, { value: api, configurable: true });
  send({ type: 'ready' });
}
