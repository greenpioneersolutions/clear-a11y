import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Finding } from '@clear-a11y/core';
import { exportTickets, planToText } from './export.js';
import { parseTicketInput } from './input.js';
import { toPlainText } from './render.js';
import type { TicketReview, TicketVerdict } from './review.js';
import { planTickets } from './sync.js';
import { buildTickets, selectFindings, ticketKey } from './ticket.js';
import type { ExistingTicket, TrackerAdapter } from './trackers/types.js';
import { config, diffOf, finding, PAGE, report } from '../test/samples.js';

const CART = 'https://shop.example.com/cart';
const DAY = '2026-12-20T10:00:00.000Z';

const a = finding();
const b = finding({ target: { selector: '#q', role: 'button', name: 'Quit' } });
const question = finding({
  ruleId: 'visual/contrast-text',
  wcag: ['1.4.3'],
  tier: 'needs-review',
  target: { selector: '#total', role: 'paragraph', name: 'Total' },
  question: 'Is this text readable against its background?',
  message: 'The text "Total" has a contrast ratio of 3.1:1.',
});
const openQuestion = finding({
  ruleId: 'visual/contrast-text',
  wcag: ['1.4.3'],
  tier: 'needs-review',
  target: { selector: '#sub', role: 'paragraph', name: 'Subtotal' },
  question: 'Is this text readable against its background?',
  message: 'The text "Subtotal" has a contrast ratio of 3.1:1.',
});

const confirmed = (over: Partial<TicketVerdict> = {}): TicketVerdict => ({
  verdict: 'confirmed',
  decidedAt: DAY,
  ...over,
});
const rejected: TicketVerdict = { verdict: 'rejected', decidedAt: DAY };

const reviewOf = (verdicts: [Finding, TicketVerdict][]): TicketReview => ({
  session: '20261220-100000-1a2b3c4d',
  verdicts: Object.fromEntries(verdicts.map(([f, v]) => [f.id, v])),
});

const inputOf = (findings: Finding[], over: Parameters<typeof report>[1] = {}) =>
  parseTicketInput(JSON.stringify(report(findings, over)));

function memoryTracker(existing: ExistingTicket[] = []): TrackerAdapter {
  return {
    tracker: 'github',
    name: 'Memory',
    attaches: false,
    defaultProject: 'acme/web',
    async list(project) {
      return existing.filter((e) => e.project === project);
    },
    async create(t, project) {
      return { key: t.key, id: '#100', open: true, project };
    },
    update: () => Promise.resolve(),
    close: () => Promise.resolve(),
    render: () => '',
  };
}

describe('which findings get a ticket with a review session', () => {
  it('leaves out findings a reviewer rejected', () => {
    const review = reviewOf([[b, rejected]]);
    const tickets = buildTickets(inputOf([a, b]), {
      config: config(),
      attachScreenshots: false,
      review,
    });
    expect(tickets.map((t) => t.key)).toEqual([a.id]);
  });

  it('files a needs-review finding a reviewer confirmed, and keeps the default for open questions', () => {
    const review = reviewOf([[question, confirmed()]]);
    const tiers = config().tiers;
    expect(tiers).not.toContain('needs-review');
    expect(selectFindings([a, question, openQuestion], tiers, review).map((f) => f.id)).toEqual([
      a.id,
      question.id,
    ]);
    // Without a review, nothing changes.
    expect(selectFindings([a, question, openQuestion], tiers).map((f) => f.id)).toEqual([a.id]);
    // With needs-review chosen, the open question is filed as before.
    expect(
      selectFindings([a, question, openQuestion], ['violation', 'likely', 'needs-review'], review)
        .length,
    ).toBe(3);
  });

  it('never files a rejected finding, whatever the tiers', () => {
    const review = reviewOf([[question, rejected]]);
    expect(selectFindings([question], ['needs-review'], review)).toEqual([]);
  });
});

describe('ticket bodies with a review session', () => {
  it('says a finding was confirmed by a reviewer, with the session and the day', () => {
    const review = reviewOf([[a, confirmed()]]);
    const [ticket] = buildTickets(inputOf([a]), {
      config: config(),
      attachScreenshots: false,
      review,
    });
    const body = toPlainText(ticket!.doc);
    expect(body).toContain(
      'Review: Confirmed by a reviewer (guided review session 20261220-100000-1a2b3c4d, 2026-12-20).',
    );
    const [plain] = buildTickets(inputOf([a]), { config: config(), attachScreenshots: false });
    expect(toPlainText(plain!.doc)).not.toContain('Review:');
  });

  it('says when one group decision confirmed every instance', () => {
    const other = finding({ page: { url: CART } });
    const third = finding({ page: { url: `${PAGE}?step=2` } });
    const group = { instances: 23, spotChecks: 2 };
    const review = reviewOf([
      [a, confirmed({ group })],
      [other, confirmed({ group })],
      [third, confirmed({ group })],
    ]);
    const input = inputOf([a, other, third], { targets: [PAGE, CART] });
    const [grouped] = buildTickets(input, {
      config: config({ group: 'instance' }),
      attachScreenshots: false,
      review,
    });
    const body = toPlainText(grouped!.doc);
    expect(body).toContain(
      'Review: Confirmed by a reviewer for all 23 instances of this problem, in one decision, spot-checked on 2 other instances (guided review session 20261220-100000-1a2b3c4d, 2026-12-20).',
    );
    expect(body).toContain(`(violation, finding ${a.id}, confirmed by a reviewer)`);

    // A one-finding ticket whose verdict came from the group says so too.
    const [single] = buildTickets(inputOf([a]), {
      config: config(),
      attachScreenshots: false,
      review,
    });
    expect(toPlainText(single!.doc)).toContain(
      'Confirmed by a reviewer for all 23 instances of this problem',
    );
  });

  it('counts instances confirmed one by one, and the rejected ones left out', () => {
    const other = finding({ page: { url: CART } });
    const third = finding({ page: { url: `${PAGE}?step=2` } });
    const review = reviewOf([
      [a, confirmed()],
      [third, rejected],
    ]);
    const tickets = buildTickets(inputOf([a, other, third]), {
      config: config({ group: 'instance' }),
      attachScreenshots: false,
      review,
    });
    expect(tickets).toHaveLength(1);
    expect(tickets[0]!.findings.map((f) => f.id).sort()).toEqual([a.id, other.id].sort());
    const body = toPlainText(tickets[0]!.doc);
    expect(body).toContain('Review: Confirmed by a reviewer: 1 of 2 instances');
    expect(body).toContain(
      '1 more instance was marked not a problem by a reviewer in guided review, so it is left out of this ticket.',
    );
  });

  it('marks confirmed elements in a rule-per-page ticket', () => {
    const review = reviewOf([
      [a, confirmed()],
      [b, confirmed()],
    ]);
    const [ticket] = buildTickets(inputOf([a, b]), {
      config: config({ group: 'rule-page' }),
      attachScreenshots: false,
      review,
    });
    const body = toPlainText(ticket!.doc);
    expect(body).toContain('Review: Confirmed by a reviewer: all 2 elements');
  });
});

describe('--close-resolved with a review session', () => {
  const plan = async (
    json: string,
    existing: ExistingTicket[],
    review: TicketReview,
    group: 'finding' | 'instance' = 'finding',
    closeResolved = true,
  ) => {
    const input = parseTicketInput(json);
    const cfg = config({ group });
    return planTickets({
      input,
      tickets: buildTickets(input, { config: cfg, attachScreenshots: false, review }),
      adapter: memoryTracker(existing),
      config: cfg,
      review,
      ...(closeResolved ? { closeResolved: true } : {}),
    });
  };

  it('closes the open ticket of a finding a reviewer rejected, with a comment', async () => {
    const review = reviewOf([[b, rejected]]);
    const existing = [
      { key: a.id, id: '#1', open: true, project: 'acme/web' },
      { key: b.id, id: '#2', open: true, project: 'acme/web' },
    ];
    const p = await plan(JSON.stringify(report([a, b])), existing, review);
    expect(p.actions.map((x) => [x.kind, x.existing?.id, x.reason])).toEqual([
      ['skip', '#1', 'already tracked as #1'],
      ['close', '#2', 'a reviewer marked it not a problem'],
    ]);
    const comment = toPlainText(p.actions[1]!.comment!);
    expect(comment).toContain('a reviewer marked this finding not a problem in guided review');
    expect(comment).toContain('20261220-100000-1a2b3c4d');
    expect(p.review).toEqual({ session: '20261220-100000-1a2b3c4d', rejected: 1, confirmed: 0 });
  });

  it('never closes without the flag', async () => {
    const review = reviewOf([[b, rejected]]);
    const p = await plan(
      JSON.stringify(report([b])),
      [{ key: b.id, id: '#2', open: true, project: 'acme/web' }],
      review,
      'finding',
      false,
    );
    expect(p.actions).toEqual([]);
  });

  it('keeps an instance ticket open while an instance is not rejected', async () => {
    const other = finding({ page: { url: CART } });
    const key = ticketKey(a, 'instance');
    const existing = [{ key, id: '#9', open: true, project: 'acme/web' }];
    const json = JSON.stringify(report([a, other], { targets: [PAGE, CART] }));
    const partly = await plan(json, existing, reviewOf([[a, rejected]]), 'instance');
    expect(partly.actions.filter((x) => x.kind === 'close')).toEqual([]);
    const all = await plan(
      json,
      existing,
      reviewOf([
        [a, rejected],
        [other, rejected],
      ]),
      'instance',
    );
    expect(all.actions.map((x) => [x.kind, x.existing?.id])).toEqual([['close', '#9']]);
    expect(toPlainText(all.actions[0]!.comment!)).toContain(
      'every finding of this ticket that is still present',
    );
  });

  it('works on a diff: a rejected recurring finding closes its ticket', async () => {
    const diff = diffOf(report([a, b]), report([a, b]));
    const p = await plan(
      JSON.stringify(diff),
      [{ key: a.id, id: '#1', open: true, project: 'acme/web' }],
      reviewOf([[a, rejected]]),
    );
    expect(p.actions.map((x) => [x.kind, x.existing?.id])).toEqual([['close', '#1']]);
  });
});

describe('exportTickets with a review session', () => {
  it('asks for the review once the input is read, and the plan text says what it changed', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tickets-review-'));
    await writeFile(join(dir, 'report.json'), JSON.stringify(report([a, b])));
    const seen: string[] = [];
    const result = await exportTickets({
      json: JSON.stringify(report([a, b])),
      inputPath: 'report.json',
      config: { tracker: 'csv' },
      cwd: dir,
      env: {},
      review: (input) => {
        seen.push(`${input.finishedAt} ${input.targets.join(',')}`);
        return reviewOf([
          [a, confirmed()],
          [b, rejected],
        ]);
      },
    });
    expect(seen).toEqual([`2026-12-05T10:01:00.000Z ${PAGE}`]);
    expect(result.plan.actions.map((x) => [x.kind, x.key])).toEqual([['create', a.id]]);
    expect(planToText(result, { inputName: 'report.json' })).toContain(
      'Review session 20261220-100000-1a2b3c4d: 1 finding(s) a reviewer marked not a problem are not filed; 1 filed finding(s) were confirmed by a reviewer.',
    );
  });
});
