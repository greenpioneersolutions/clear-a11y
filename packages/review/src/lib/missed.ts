import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { getSuccessCriterion, type ExpectedPage, type Finding } from '@clear-a11y/core';
import { MANUAL_RULE_ID } from './manual.js';
import type { ReviewSession } from './schema.js';
import {
  readSnapshot,
  renderSnapshot,
  hasTarget,
  TARGET_SELECTOR,
  type SanitizeReport,
} from './snapshot.js';

/**
 * Fixture drafts from the issues a tester logged in guided review (the scan's false negatives).
 * Everything here is pure except writeMissedExport. Nothing is filed or sent: the export is local
 * files, and its README tells the person to check every file before sharing it.
 */

/** Area under fixtures/site/ and fixtures/expected/ that drafts go to (pages named by SC). */
export const MISSED_AREA = 'wcag';

export interface FixtureDraft {
  /** The logged finding's id. */
  findingId: string;
  sc: string;
  /** Page path under fixtures/site/, without `.html`: `wcag/2-4-4-missed-1a2b3c4d`. */
  pagePath: string;
  /** The fixture page draft. */
  html: string;
  /** The entry for fixtures/expected/<pagePath>.json. */
  expected: ExpectedPage;
  /** A "Missed issue" report following .github/ISSUE_TEMPLATE/missed-issue.yml. */
  issue: { title: string; body: string };
  /** False when the issue was logged before snapshots were captured: the page is a stub. */
  fromSnapshot: boolean;
  /** What to check by hand, in plain sentences. */
  notes: string[];
}

export interface MissedExportFile {
  /** Relative to the export folder. */
  path: string;
  content: string;
}

export interface MissedExport {
  drafts: FixtureDraft[];
  files: MissedExportFile[];
}

/*
 * The note is free text that may quote the page, so the redaction scans it by hand, in one pass
 * per kind, instead of with backtracking regular expressions (which can take quadratic time on
 * long runs of the same character). Each scanner looks at every character a bounded number of
 * times. When in doubt they redact more, not less.
 */
const isSpace = (c: string) => /\s/.test(c);
const isDigit = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9';
const isLetter = (c: string | undefined) =>
  c !== undefined && ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z'));
const isWordChar = (c: string | undefined) => isLetter(c) || isDigit(c) || c === '_';

/** Characters that end an email address's local part or domain. */
const isEmailStop = (c: string) => isSpace(c) || '@<>()"\''.includes(c);
/** Characters that end a URL. */
const isUrlStop = (c: string) => isSpace(c) || '<>"\')'.includes(c);
/** Characters of a URL scheme (`https`, `git+ssh`). */
const isSchemeChar = (c: string) => isLetter(c) || isDigit(c) || '+.-'.includes(c);
/** Characters that can sit between the digits of a phone number. */
const isPhoneChar = (c: string) => isDigit(c) || isSpace(c) || '().-'.includes(c);

/** `name@host.tld`: a local part, `@`, and a domain with a dot followed by 2+ letters. */
function redactEmails(s: string): string {
  let out = '';
  let from = 0;
  for (let at = s.indexOf('@'); at !== -1; at = s.indexOf('@', Math.max(at + 1, from))) {
    let start = at;
    while (start > from && !isEmailStop(s[start - 1] as string)) start--;
    let domainEnd = at + 1;
    while (domainEnd < s.length && !isEmailStop(s[domainEnd] as string)) domainEnd++;
    // The last dot in the domain (not its first character) followed by two letters.
    let end = -1;
    for (let k = domainEnd - 3; k >= at + 2; k--) {
      if (s[k] === '.' && isLetter(s[k + 1]) && isLetter(s[k + 2])) {
        end = k + 3;
        while (end < domainEnd && isLetter(s[end])) end++;
        break;
      }
    }
    if (start < at && end !== -1) {
      out += `${s.slice(from, start)}[email]`;
      from = end;
    }
  }
  return out + s.slice(from);
}

/** Anything with `://` (and the scheme before it), or a word starting with `www.`. */
function redactUrls(s: string): string {
  let out = '';
  let from = 0;
  // Start of the run of scheme characters that ends at i.
  let schemeStart = 0;
  let i = 0;
  while (i < s.length) {
    const c = s[i] as string;
    let start = -1;
    let body = -1;
    if (c === ':' && s.startsWith('//', i + 1)) {
      start = schemeStart;
      body = i + 3;
    } else if (
      (c === 'w' || c === 'W') &&
      s.slice(i, i + 4).toLowerCase() === 'www.' &&
      !isWordChar(s[i - 1])
    ) {
      start = i;
      body = i + 4;
    }
    if (start !== -1) {
      let end = body;
      while (end < s.length && !isUrlStop(s[end] as string)) end++;
      if (end > body) {
        out += `${s.slice(from, start)}[url]`;
        from = end;
        schemeStart = end;
        i = end;
        continue;
      }
    }
    if (!isSchemeChar(c)) schemeStart = i + 1;
    i++;
  }
  return out + s.slice(from);
}

/** Runs of 8+ digits, with spaces, dots, dashes or brackets between them, and an optional `+`. */
function redactPhones(s: string): string {
  let out = '';
  let from = 0;
  let i = 0;
  while (i < s.length) {
    const first = s[i] === '+' && isDigit(s[i + 1]) ? i + 1 : isDigit(s[i]) ? i : -1;
    if (first === -1) {
      i++;
      continue;
    }
    let runEnd = first + 1;
    let lastDigit = first;
    let digits = 1;
    while (runEnd < s.length && isPhoneChar(s[runEnd] as string)) {
      if (isDigit(s[runEnd])) {
        lastDigit = runEnd;
        digits++;
      }
      runEnd++;
    }
    // At least 7 characters between the first and last digit, and 8 digits in all.
    if (lastDigit - first >= 8 && digits >= 8) {
      out += `${s.slice(from, i)}[number]`;
      from = lastDigit + 1;
    }
    // A later start inside the same run ends at the same last digit, so it can't do better.
    i = Math.max(runEnd, i + 1);
  }
  return out + s.slice(from);
}

/**
 * Takes URLs, emails and phone numbers out of the tester's note. The rest of the note stays: it
 * says what is wrong, which the fixture needs. A person still reads it before sharing.
 */
export function redactNote(note: string): string {
  return redactPhones(redactUrls(redactEmails(note)))
    .replace(/\s+/g, ' ')
    .trim();
}

/** A comment body that can't end the comment early. */
const commentSafe = (s: string) => s.replace(/--+/g, '-').replace(/>/g, ')');
const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** `wcag/2-4-4-missed-1a2b3c4d`. */
export function draftPagePath(finding: Finding): string {
  // Only digits and dashes: the path is built from a session file, which could have been edited.
  const sc = (finding.wcag[0] ?? '').replace(/[^0-9.]/g, '').replace(/\./g, '-') || 'x';
  const id = finding.id
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(0, 8)
    .toLowerCase();
  return `${MISSED_AREA}/${sc}-missed-${id}`;
}

function reportNotes(r: SanitizeReport): string[] {
  const notes: string[] = [];
  const removed = [
    r.removedScripts && `${r.removedScripts} script(s)`,
    r.removedEventHandlers && `${r.removedEventHandlers} inline event handler(s)`,
    r.removedUrls && `${r.removedUrls} URL(s)`,
    r.removedClasses && `${r.removedClasses} class attribute(s)`,
    r.removedInlineStyles && `${r.removedInlineStyles} inline style attribute(s)`,
    r.removedDataAttributes && `${r.removedDataAttributes} data-* attribute(s)`,
    r.removedOtherAttributes && `${r.removedOtherAttributes} other attribute(s)`,
    r.removedElements && `${r.removedElements} element(s) such as style, iframe content or embeds`,
  ].filter(Boolean);
  if (removed.length) notes.push(`Removed ${removed.join(', ')}.`);
  if (r.removedEventHandlers || r.removedScripts) {
    notes.push(
      'Scripts are gone. If the barrier depends on behaviour (a click handler, a focus trap), write the smallest script that shows it.',
    );
  }
  if (r.renamedCustomElements) {
    notes.push(
      `Renamed ${r.renamedCustomElements} custom element(s) to custom-element-N; their shadow DOM and behaviour are not in the draft.`,
    );
  }
  if (r.danglingReferences) {
    notes.push(
      `${r.danglingReferences} id reference(s) (aria-labelledby, for, ...) point at elements outside the draft. Add those elements if the barrier depends on them.`,
    );
  }
  if (r.truncated) notes.push('The copy was cut short because the area was large.');
  return notes;
}

function criterionLabel(sc: string): string {
  const c = getSuccessCriterion(sc);
  return c ? `${sc} ${c.title}` : sc;
}

/** Builds the fixture draft, expected entry and issue report for one logged issue. Pure. */
export function buildFixtureDraft(
  finding: Finding,
  session: Pick<ReviewSession, 'findings' | 'source'>,
): FixtureDraft {
  const sc = finding.wcag[0] ?? '';
  const pagePath = draftPagePath(finding);
  const label = criterionLabel(sc);
  const title = `Missed issue: ${label}`;
  const description = redactNote(finding.message);
  const read = readSnapshot(finding.evidence.data?.['snapshot']);
  const fromSnapshot = !!read && hasTarget(read.snapshot.root);
  const notes: string[] = [
    'All text was replaced with placeholder words of the same length, URLs were removed and ids were renamed. If the barrier is about wording (a vague link, a wrong label), write text that shows it.',
  ];
  if (read && fromSnapshot) notes.push(...reportNotes(read.snapshot.removed ?? read.report));
  else {
    notes.push(
      'This issue has no page copy (it was logged before Clear A11Y captured one). The page is a stub: build the barrier by hand.',
    );
  }
  notes.push(
    'Hover and focus styles are not copied. If the barrier is about them (2.4.7, 1.4.13), add the CSS.',
  );
  if (finding.page.state !== 'default') {
    notes.push(
      'The issue was logged in a hidden state (an open menu, dialog or form error). The draft shows the element as it looked then; add what opens it if the barrier depends on that.',
    );
  }

  const lang = read?.snapshot.lang ?? 'en';
  const body =
    read && fromSnapshot
      ? renderSnapshot(read.snapshot.root, '    ')
      : `    <main>\n      <h1>${escapeHtml(title)}</h1>\n      <p>TODO: build the barrier here.</p>\n    </main>`;
  const html = [
    '<!doctype html>',
    `<html lang="${lang}">`,
    '  <head>',
    '    <meta charset="utf-8" />',
    '    <meta name="viewport" content="width=device-width, initial-scale=1" />',
    `    <title>${escapeHtml(title)}</title>`,
    '  </head>',
    '  <body>',
    `    <!-- Seeded barrier: ${commentSafe(description)} -->`,
    `    <!-- WCAG: ${commentSafe(sc)}. Expected findings live in fixtures/expected/${pagePath}.json -->`,
    '    <!-- Draft from a missed issue logged in guided review. Check it before you share it. -->',
    body,
    '  </body>',
    '</html>',
    '',
  ].join('\n');

  const expected: ExpectedPage = {
    page: `${pagePath}.html`,
    title,
    correctPattern: false,
    issues: [
      {
        id: `${pagePath}#1`,
        wcag: [...finding.wcag],
        selector: fromSnapshot ? TARGET_SELECTOR : 'TODO',
        layer: 'TODO',
        description,
      },
    ],
  };

  const others = session.findings.filter(
    (f) =>
      f.page.url === finding.page.url &&
      f.target.selector === finding.target.selector &&
      f.ruleId !== MANUAL_RULE_ID,
  );
  const reported = others.length
    ? `Findings on this element, none for this barrier: ${[...new Set(others.map((f) => `\`${f.ruleId}\` (${f.tier})`))].join(', ')}.`
    : 'Nothing on this element.';
  const issueBody = [
    '<!-- Drafted by `clear-a11y review --export-missed`. Check every line before you file it: no real names, URLs, brands or private details. -->',
    '',
    '### WCAG success criterion',
    '',
    finding.wcag.map(criterionLabel).join(', '),
    '',
    '### Minimal HTML reproduction',
    '',
    '```html',
    html.trimEnd(),
    '```',
    '',
    '### Who is affected, and how?',
    '',
    description,
    '',
    '### How did a human auditor find it?',
    '',
    `Logged by hand in Clear A11Y guided review (\`clear-a11y review\`), at the ${finding.page.viewport} viewport${finding.page.state !== 'default' ? ', in a hidden state' : ''}. TODO: add the steps and tools you used (keyboard only, screen reader and browser, zoom, contrast checker).`,
    '',
    '### What did Clear A11Y report?',
    '',
    reported,
    '',
    '### Clear A11Y version',
    '',
    session.source.tool.version,
    '',
  ].join('\n');

  return {
    findingId: finding.id,
    sc,
    pagePath,
    html,
    expected,
    issue: { title: `missed: ${label}`, body: issueBody },
    fromSnapshot,
    notes,
  };
}

function readme(drafts: readonly FixtureDraft[]): string {
  const lines = [
    '# Missed issues: fixture drafts',
    '',
    '**Check every file before you share it.** These drafts come from pages you reviewed, which may be private. Clear A11Y replaced text with placeholders, removed URLs, scripts, classes and data attributes, and renamed ids, but only a person can tell whether something private is left (a product name in a custom element, a distinctive layout, a detail in your own notes).',
    '',
    'Nothing here was filed or sent anywhere.',
    '',
    'Each logged issue has:',
    '',
    '- `fixtures/site/<page>.html`: a minimal page with the element and its nearest meaningful ancestor, computed styles inlined.',
    '- `fixtures/expected/<page>.json`: the expected-findings entry (success criterion, selector, your description).',
    '- `issues/<page>.md`: a "Missed issue" report with the fields of the issue form, to paste or file with `gh`.',
    '',
    '## Turn a draft into a fixture',
    '',
    '1. Open the page and check it still shows the barrier. Fix what the notes below mention.',
    '2. Set `layer` in the expected file to the engine layer that should catch it (`static`, `keyboard`, `states`, `visual`, `at`, `widgets`, `voice`, `ai`, `persona`).',
    '3. Rename the page to say what the barrier is, and update `page` and `id` in the expected file.',
    '4. Copy both files into the repo under `fixtures/`, add a correct-pattern page if the area needs one, then run `pnpm nx test fixtures` and `pnpm nx run bench:run`.',
    '',
    'Or file the report first (after checking it):',
    '',
    '```sh',
    'gh issue create --repo greenpioneersolutions/clear-a11y --label false-negative --label needs-repro \\',
    '  --title "<title below>" --body-file issues/<page>.md',
    '```',
    '',
    'See "From a missed issue to a fixture" in CONTRIBUTING.md.',
    '',
    '## Drafts',
    '',
  ];
  for (const d of drafts) {
    const page = d.pagePath.split('/').pop() as string;
    lines.push(`### ${d.pagePath}`, '');
    lines.push(`- Page: \`fixtures/site/${d.pagePath}.html\``);
    lines.push(`- Expected: \`fixtures/expected/${d.pagePath}.json\``);
    lines.push(`- Report: \`issues/${page}.md\` (title: \`${d.issue.title}\`)`);
    for (const n of d.notes) lines.push(`- ${n}`);
    lines.push('');
  }
  return lines.join('\n');
}

/** Builds every draft for the issues logged in a session, and the files to write. Pure. */
export function buildMissedExport(session: ReviewSession): MissedExport {
  const drafts = session.manual.map((f) => buildFixtureDraft(f, session));
  const files: MissedExportFile[] = drafts.flatMap((d) => [
    { path: `fixtures/site/${d.pagePath}.html`, content: d.html },
    {
      path: `fixtures/expected/${d.pagePath}.json`,
      content: JSON.stringify(d.expected, null, 2) + '\n',
    },
    { path: `issues/${d.pagePath.split('/').pop() as string}.md`, content: d.issue.body },
  ]);
  if (drafts.length) files.push({ path: 'README.md', content: readme(drafts) });
  return { drafts, files };
}

/** Writes the export under `dir`. Returns the written paths. */
export async function writeMissedExport(dir: string, exp: MissedExport): Promise<string[]> {
  const written: string[] = [];
  for (const f of exp.files) {
    const file = join(dir, f.path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, f.content);
    written.push(file);
  }
  return written;
}
