import type { Finding } from '@clear-a11y/core';
import { getSuccessCriterion } from '@clear-a11y/core';
import type { AuditItem, AuditReport } from './audit.js';
import { byPage } from './audit.js';
import { describeCarried } from './carry.js';
import { describeReasons, displayPage, samplePageStatusText, type AuditSample } from './sample.js';
import { isEvidenceImage } from './evidence.js';
import { screenReaderView, type CappedList } from './screen-reader.js';
import { formatDuration } from './session.js';
import { titleTable } from './titles.js';

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const TIER_LABEL: Record<Finding['tier'], string> = {
  violation: 'Violation',
  likely: 'Likely',
  'needs-review': 'Needs review',
};

const date = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
};

function criteria(f: Finding): string {
  if (!f.wcag.length) return 'Best practice (no WCAG criterion)';
  return f.wcag
    .map((sc) => {
      const c = getSuccessCriterion(sc);
      return c
        ? `<a href="${escapeHtml(c.understanding)}">${escapeHtml(sc)} ${escapeHtml(c.title)}</a> (${c.level})`
        : escapeHtml(sc);
    })
    .join(', ');
}

/**
 * Evidence captured with an issue the tester logged (#182): the screenshots, the keyboard path to
 * the element and its accessibility tree. Only well-formed image data URIs are shown; text is
 * escaped. The alt texts are fixed: page text never goes into them.
 */
function loggedEvidence(f: Finding): [string, string][] {
  const e = f.evidence;
  const rows: [string, string][] = [];
  if (isEvidenceImage(e.screenshot))
    rows.push([
      'Screenshot',
      `<img class="shot" src="${escapeHtml(e.screenshot)}" alt="The element with the issue, with a margin around it, when the issue was logged">`,
    ]);
  const view = e.data?.['viewportScreenshot'];
  if (isEvidenceImage(view))
    rows.push([
      'Visible page',
      `<img class="thumb" src="${escapeHtml(view)}" alt="The part of the page that was on screen when the issue was logged">`,
    ]);
  if (e.focusPath?.length)
    rows.push([
      'Keyboard path',
      `<ol class="path">` +
        e.focusPath
          .map(
            (s) =>
              `<li><code>${escapeHtml(s.selector)}</code>${s.role ? ` ${escapeHtml(s.role)}` : ''}${s.name ? ` "${escapeHtml(s.name)}"` : ''}</li>`,
          )
          .join('') +
        `</ol>`,
    ]);
  if (e.axTree) rows.push(['Accessibility tree', `<pre class="ax">${escapeHtml(e.axTree)}</pre>`]);
  return rows;
}

/** An ordered list under a bold label, with a line for the entries left out. Text is escaped. */
function labelledList(label: string, list: CappedList | undefined, more: string): string {
  if (!list?.items.length) return '';
  return (
    `<p><strong>${label}:</strong></p><ol>` +
    list.items.map((t) => `<li>${escapeHtml(t)}</li>`).join('') +
    `</ol>` +
    (list.more > 0 ? `<p>${list.more} more ${more}, in the finding's evidence.</p>` : '')
  );
}

/**
 * What a screen reader would say for the finding (#182 item 3), from the evidence it carries: the
 * announcement, the virtual screen reader's reading order and landmark list, a real screen
 * reader's confirmation, and the accessibility tree. Logged issues show their tree with the rest
 * of their evidence, so `axTree: false` leaves it out here.
 */
function screenReaderRows(f: Finding, options: { axTree: boolean }): [string, string][] {
  const view = screenReaderView(f, { axTree: options.axTree });
  if (!view) return [];
  const rows: [string, string][] = [];
  const said =
    labelledList('What it says', view.speech, 'lines') +
    (view.order
      ? labelledList('Read in this order', view.order.read, 'items') +
        labelledList('Shown in this order', view.order.shown, 'items')
      : '') +
    labelledList('Landmarks, in page order', view.landmarks, 'landmarks');
  if (said)
    rows.push([
      'Screen reader',
      `<div class="speech"><p class="sr-note">${escapeHtml(view.note)}</p>` +
        (view.confirmed ? `<p>${escapeHtml(view.confirmed)}</p>` : '') +
        (view.confirmedSpeechLabel
          ? labelledList(escapeHtml(view.confirmedSpeechLabel), view.confirmedSpeech, 'lines')
          : '') +
        `${said}</div>`,
    ]);
  if (view.axTree)
    rows.push(['Accessibility tree', `<pre class="ax">${escapeHtml(view.axTree)}</pre>`]);
  return rows;
}

function issue(
  f: Finding,
  n: number,
  opts: { verdict?: AuditItem['verdict']; kind: 'confirmed' | 'manual' | 'rejected' | 'other' },
) {
  const v = opts.verdict;
  const facts: [string, string][] = [
    ...(opts.kind === 'other'
      ? [['Status', v ? 'Skipped' : 'Not reviewed'] as [string, string]]
      : []),
    ['WCAG', criteria(f)],
    ['Element', `<code>${escapeHtml(f.target.selector)}</code>`],
  ];
  if (f.page.state !== 'default') facts.push(['Page state', escapeHtml(f.page.state)]);
  if (f.page.viewport !== 'desktop') facts.push(['Viewport', escapeHtml(f.page.viewport)]);
  if (opts.kind === 'manual') {
    facts.push(['Logged by', escapeHtml(String(f.evidence.data?.['tester'] ?? 'tester'))]);
  } else {
    facts.push(['Found by', `${escapeHtml(f.engine)}, rule <code>${escapeHtml(f.ruleId)}</code>`]);
    facts.push(['Scan tier', TIER_LABEL[f.tier]]);
  }
  if (f.fix && opts.kind !== 'rejected') facts.push(['How to fix', escapeHtml(f.fix)]);
  const carried = v ? describeCarried(v) : undefined;
  if (carried) {
    facts.push(['Carried', escapeHtml(carried)]);
  } else if (v?.group?.applied) {
    facts.push([
      'Decided',
      'For the group: the tester judged another instance of the same problem and applied the verdict here',
    ]);
  }
  if (v?.note) facts.push(['Tester note', escapeHtml(v.note)]);
  if (f.evidence.html) facts.push(['HTML', `<code>${escapeHtml(f.evidence.html)}</code>`]);
  if (opts.kind === 'manual') facts.push(...loggedEvidence(f));
  facts.push(...screenReaderRows(f, { axTree: opts.kind !== 'manual' }));
  return (
    `<li class="issue"><h4>${n}. ${escapeHtml(f.message)}</h4><dl>` +
    facts.map(([k, val]) => `<dt>${k}</dt><dd>${val}</dd>`).join('') +
    `</dl></li>`
  );
}

function pageSections(
  list: readonly { finding: Finding; verdict?: AuditItem['verdict'] }[],
  kind: 'confirmed' | 'manual' | 'rejected' | 'other',
  headingLevel = 3,
): string {
  let n = 0;
  return byPage(list.map((i) => ({ ...i, page: i.finding.page })))
    .map(
      ([url, items]) =>
        `<section class="page"><h${headingLevel}>Page: <span class="url">${escapeHtml(url)}</span></h${headingLevel}><ol class="issues">` +
        items
          .map((i) => issue(i.finding, ++n, { ...(i.verdict ? { verdict: i.verdict } : {}), kind }))
          .join('') +
        `</ol></section>`,
    )
    .join('');
}

/**
 * The page sample the review walked (#183 item 4): what it is, how much of it the tester reviewed,
 * each sampled page with its template and status, and each template. Text is escaped.
 */
function sampleSection(sample: AuditSample): string {
  const c = sample.coverage;
  const stat = (value: string, label: string) => `<li><strong>${value}</strong> ${label}</li>`;
  const open = [
    c.skipped
      ? `${c.skipped} sampled ${c.skipped === 1 ? 'page was' : 'pages were'} passed over`
      : '',
    c.open ? `${c.open} ${c.open === 1 ? 'was' : 'were'} not reached yet` : '',
  ].filter(Boolean);
  const pages = sample.pages
    .map((p) => {
      const decided =
        p.scanned === false
          ? 'Not in the scan'
          : p.findings
            ? `${p.decided} of ${p.findings} decided`
            : 'None found';
      const logged = p.manual ? `<br>${p.manual} logged by the tester` : '';
      const status =
        samplePageStatusText(p) +
        (p.review ? `, ${date(p.review.at)}` : '') +
        (p.review?.note ? `<br>Note: ${escapeHtml(p.review.note)}` : '');
      return (
        `<tr><th scope="row"><span class="url">${escapeHtml(displayPage(p.url, sample.site))}</span></th>` +
        `<td>${escapeHtml(p.template)}</td><td>${escapeHtml(describeReasons(p))}</td>` +
        `<td>${decided}${logged}</td><td>${status}</td></tr>`
      );
    })
    .join('');
  const templates = sample.templates
    .map(
      (t) =>
        `<tr><th scope="row">${escapeHtml(t.id)}</th><td>${t.patterns.map((x) => `<code>${escapeHtml(x)}</code>`).join(' ') || '–'}</td>` +
        `<td class="num">${t.pages}</td><td class="num">${t.sampled}</td><td class="num">${t.reviewed}</td></tr>`,
    )
    .join('');
  return `<section id="sample" aria-labelledby="sample-h"><h2 id="sample-h">Page sample (WCAG-EM)</h2>
<p>This review walked a page sample of <span class="url">${escapeHtml(sample.site)}</span> proposed by <code>clear-a11y sample</code>, after step 3 of the W3C's <a href="https://www.w3.org/TR/WCAG-EM/">WCAG-EM</a> method: common pages, pages of essential flows, ${sample.perTemplate === 2 ? 'two pages' : 'one page'} of each template (pages that share a layout) and a few random pages. Seed <code>${escapeHtml(sample.seed)}</code>: the same pages and seed give the same sample.${sample.file ? ` Sample file: <code>${escapeHtml(sample.file)}</code>.` : ''}</p>
<ul class="stats">${stat(`${c.reviewed} of ${c.sampled}`, 'sampled pages reviewed')}${stat(`${c.templatesReviewed} of ${c.templates}`, 'templates with a reviewed page')}${stat(`${c.pagesRepresented} of ${c.pagesFound}`, 'pages found are in those templates')}</ul>
<p class="note">A page counts as reviewed when the tester marked it reviewed after judging its findings and checking the rest of the page by hand. Pages of one template share a layout, not their content: the images, headings and link text of the pages left out still need their own check.${open.length ? ` ${escapeHtml(open.join(', and '))}.` : ''}</p>
<div class="table-wrap"><table><caption>Sampled pages, in review order</caption>
<thead><tr><th scope="col">Page</th><th scope="col">Template</th><th scope="col">In the sample as</th><th scope="col">Findings</th><th scope="col">Status</th></tr></thead><tbody>${pages}</tbody></table></div>
<div class="table-wrap"><table><caption>Templates: pages that share a layout</caption>
<thead><tr><th scope="col">Template</th><th scope="col">URL patterns</th><th scope="col" class="num">Pages found</th><th scope="col" class="num">Sampled</th><th scope="col" class="num">Reviewed</th></tr></thead><tbody>${templates}</tbody></table></div>
</section>
`;
}

const STYLES = `
*,*::before,*::after{box-sizing:border-box}
body{margin:0;font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1b1b1b;background:#fff}
main{max-width:60rem;margin:0 auto;padding:1.5rem 1rem 3rem}
h1{font-size:1.8rem;line-height:1.25;margin:0 0 .5rem}
h2{font-size:1.4rem;margin:2.5rem 0 .75rem;padding-top:.5rem;border-top:2px solid #1b1b1b}
h3{font-size:1.1rem;margin:1.5rem 0 .5rem}
h4{font-size:1rem;margin:0 0 .5rem}
a{color:#0b4dbd;text-decoration-thickness:1px;text-underline-offset:2px}
a:focus-visible,summary:focus-visible{outline:3px solid #1b1b1b;outline-offset:2px}
code{font:.9em/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:#f1f3f5;padding:.05em .3em;border-radius:3px;overflow-wrap:anywhere}
.url{overflow-wrap:anywhere;font-weight:normal}
.lead{font-size:1.05rem;margin:.25rem 0 1rem}
dl.meta{display:grid;grid-template-columns:max-content 1fr;gap:.25rem 1rem;margin:1rem 0}
dl.meta dt{font-weight:600}
dl.meta dd{margin:0;overflow-wrap:anywhere}
.stats{display:flex;flex-wrap:wrap;gap:.75rem;padding:0;margin:1rem 0;list-style:none}
.stats li{border:1px solid #6b6b6b;border-radius:6px;padding:.5rem .9rem;min-width:8.5rem}
.stats strong{display:block;font-size:1.5rem;line-height:1.2}
.table-wrap{overflow-x:auto}
table{border-collapse:collapse;width:100%;margin:.5rem 0}
caption{text-align:left;font-weight:600;padding:.25rem 0}
th,td{border:1px solid #8a8a8a;padding:.4rem .6rem;text-align:left;vertical-align:top}
thead th{background:#eef0f3}
td.num,th.num{text-align:right}
ol.issues{padding-left:0;list-style:none}
li.issue{border:1px solid #6b6b6b;border-left:6px solid #b3261e;border-radius:6px;padding:.75rem 1rem;margin:0 0 1rem}
.rejected li.issue{border-left-color:#5c5c5c}
.other li.issue{border-left-color:#0b4dbd}
li.issue dl{display:grid;grid-template-columns:max-content 1fr;gap:.2rem 1rem;margin:0}
li.issue dt{font-weight:600}
li.issue dd{margin:0;overflow-wrap:anywhere}
img.shot,img.thumb{display:block;max-width:100%;height:auto;border:1px solid #6b6b6b}
img.thumb{max-width:min(100%,24rem)}
ol.path{margin:0;padding-left:1.5rem}
.speech p{margin:0 0 .3rem}.speech ol{margin:0 0 .5rem;padding-left:1.5rem}.speech li{overflow-wrap:anywhere}
.sr-note{font-style:italic}
pre.ax{margin:0;font:.9em/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:#f1f3f5;padding:.4rem .6rem;border-radius:3px;white-space:pre-wrap;overflow-wrap:anywhere}
.note{background:#f6f7f9;border-left:4px solid #6b6b6b;padding:.5rem .75rem}
@media (max-width:40rem){dl.meta,li.issue dl{grid-template-columns:1fr}dl.meta dd,li.issue dd{margin-bottom:.4rem}}
@media print{h2{break-before:auto}li.issue{break-inside:avoid}a{color:inherit}}
`;

/**
 * The report's title: the page for a one-page review, else the site and the number of pages
 * (or just the number when the pages are on several sites).
 */
export function auditTitle(report: Pick<AuditReport, 'source' | 'scope'>): string {
  const pages = report.scope.pages.length ? report.scope.pages : report.source.targets;
  if (pages.length <= 1) return `Accessibility audit: ${pages[0] ?? 'review'}`;
  const hosts = new Set(
    pages.map((p) => {
      try {
        return new URL(p).host;
      } catch {
        return p;
      }
    }),
  );
  const [host] = [...hosts];
  return hosts.size === 1 && host
    ? `Accessibility audit: ${host} (${pages.length} pages)`
    : `Accessibility audit: ${pages.length} pages`;
}

/** Self-contained, accessible HTML audit report (no scripts, no external requests). */
export function renderAuditHtml(report: AuditReport): string {
  const s = report.summary;
  const title = auditTitle(report);
  const meta: [string, string][] = [
    ['Tester', escapeHtml(report.session.tester)],
    ['Review started', date(report.session.createdAt)],
    ['Last updated', date(report.session.updatedAt)],
    ['Review time', escapeHtml(formatDuration(report.session.totalTimeMs))],
    [
      'Average per item',
      report.session.averageItemMs ? escapeHtml(formatDuration(report.session.averageItemMs)) : '–',
    ],
    ['Pages reviewed', report.scope.pages.map((p) => `<code>${escapeHtml(p)}</code>`).join('<br>')],
    [
      'Automated scan',
      `${escapeHtml(report.source.tool.name)} ${escapeHtml(report.source.tool.version)}, ${date(report.source.scannedAt)}`,
    ],
    ['Session', `<code>${escapeHtml(report.session.id)}</code>`],
  ];
  if (s.carried && report.carriedFrom?.length) {
    meta.push([
      'Carried from',
      report.carriedFrom
        .map(
          (c) => `<code>${escapeHtml(c.id)}</code> (${escapeHtml(c.tester)}, ${date(c.createdAt)})`,
        )
        .join('<br>'),
    ]);
  }
  const stat = (n: number, label: string) => `<li><strong>${n}</strong> ${label}</li>`;
  const criteriaTable = report.criteria.length
    ? `<div class="table-wrap"><table><caption>Success criteria with at least one tester decision</caption>` +
      `<thead><tr><th scope="col">Success criterion</th><th scope="col">Level</th><th scope="col" class="num">Issues</th><th scope="col" class="num">Confirmed</th><th scope="col" class="num">Logged by tester</th><th scope="col" class="num">Rejected</th></tr></thead><tbody>` +
      report.criteria
        .map(
          (c) =>
            `<tr><th scope="row">${escapeHtml(c.sc)} ${escapeHtml(c.title)}</th><td>${escapeHtml(c.level)}</td><td class="num">${c.issues}</td><td class="num">${c.confirmed}</td><td class="num">${c.manual}</td><td class="num">${c.rejected}</td></tr>`,
        )
        .join('') +
      `</tbody></table></div>`
    : '<p>No decisions were made in this review yet.</p>';

  const titles = report.titles?.length ? titleTable(report.titles) : undefined;
  const titlesTable = titles
    ? `<div class="table-wrap"><table><caption>Title and main heading of each page</caption>` +
      `<thead><tr><th scope="col">Page</th><th scope="col">Title</th><th scope="col">Main heading</th><th scope="col" class="num">Other pages with this title</th></tr></thead><tbody>` +
      titles.rows
        .map(
          (r) =>
            `<tr><th scope="row"><span class="url">${escapeHtml(r.url)}</span>${r.state !== 'default' ? `<br>State: ${escapeHtml(r.state)}` : ''}</th>` +
            `<td>${r.title ? escapeHtml(r.title) : '(no title)'}</td>` +
            `<td>${r.heading ? escapeHtml(r.heading) : r.source === 'review' ? 'No main heading' : 'Not read'}</td>` +
            `<td class="num">${r.sharedWith}</td></tr>`,
        )
        .join('') +
      `</tbody></table></div>`
    : '';

  const manual = report.manual.map((finding) => ({ finding }));
  const section = (
    id: string,
    heading: string,
    intro: string,
    body: string,
    empty: string,
    cls = '',
  ) =>
    `<section id="${id}" aria-labelledby="${id}-h"${cls ? ` class="${cls}"` : ''}><h2 id="${id}-h">${heading}</h2><p>${intro}</p>${body || `<p>${empty}</p>`}</section>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${STYLES}</style>
</head>
<body>
<main>
<h1>${escapeHtml(title)}</h1>
<p class="lead">A guided accessibility review: an automated Clear A11Y scan, with every finding judged on the live page by a tester, plus the issues the tester logged themselves.</p>
<dl class="meta">${meta.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
<nav aria-label="Sections"><ul>
<li><a href="#summary">Summary</a></li>
${report.sample ? '<li><a href="#sample">Page sample</a></li>\n' : ''}<li><a href="#criteria">Success criteria covered</a></li>
<li><a href="#issues">Confirmed issues (${s.confirmed})</a></li>
<li><a href="#manual">Issues logged by the tester (${s.manual})</a></li>
<li><a href="#rejected">Rejected findings (${s.rejected})</a></li>
<li><a href="#open">Skipped and not reviewed (${s.skipped + s.notReviewed})</a></li>
${titles ? '<li><a href="#titles">Page titles</a></li>\n' : ''}</ul></nav>
<section id="summary" aria-labelledby="summary-h"><h2 id="summary-h">Summary</h2>
<ul class="stats">${stat(s.issues, 'issues to fix')}${stat(s.confirmed, 'confirmed findings')}${stat(s.manual, 'logged by the tester')}${stat(s.rejected, 'rejected as not a barrier')}${stat(s.skipped, 'skipped')}${stat(s.notReviewed, 'not reviewed')}${s.carried ? stat(s.carried, 'carried from an earlier review') : ''}</ul>
<p class="note">Rejected findings stay in this report as feedback on the automated checks. A tester's decision never changes a finding's tier.${s.carried ? ` ${s.carried} decisions were carried from an earlier review because nothing they depend on had changed; each one says so.` : ''}${s.notReviewed ? ` ${s.notReviewed} of ${s.inScope} findings were not reviewed yet; they are listed at the end.` : ''}</p>
</section>
${report.sample ? sampleSection(report.sample) : ''}<section id="criteria" aria-labelledby="criteria-h"><h2 id="criteria-h">Success criteria covered</h2>
<p>"Covered" means the tester decided at least one finding for the criterion or logged an issue against it. It does not mean the criterion was fully tested on every page.</p>
${criteriaTable}
</section>
${section('issues', 'Confirmed issues', 'Findings from the automated scan that the tester confirmed as real barriers.', pageSections(report.confirmed, 'confirmed'), 'The tester confirmed no automated findings.')}
${section('manual', 'Issues logged by the tester', 'Barriers the tester found that the automated scan did not report.', pageSections(manual, 'manual'), 'The tester logged no issues of their own.')}
${section('rejected', 'Rejected findings', 'Automated findings the tester judged not to be barriers (false positives). Kept as feedback for the checks.', pageSections(report.rejected, 'rejected'), 'The tester rejected no findings.', 'rejected')}
${section('open', 'Skipped and not reviewed', 'Findings without a decision. Review them before treating this audit as complete.', pageSections([...report.skipped, ...report.notReviewed], 'other'), 'Every finding has a decision.', 'other')}
${
  titles
    ? `<section id="titles" aria-labelledby="titles-h"><h2 id="titles-h">Page titles</h2>
<p>Each page's title next to its main heading, for the 2.4.2 Page Titled questions: ${escapeHtml(titles.question)} Titles are as the scan read them, or as the page showed them when the tester opened it.</p>
${titlesTable}
</section>
`
    : ''
}<p><small>Generated ${date(report.generatedAt)} by ${escapeHtml(report.tool.name)} ${escapeHtml(report.tool.version)}.</small></p>
</main>
</body>
</html>
`;
}
