import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import {
  decidedVerdicts,
  findReportSessions,
  loadSession,
  loggedIssues,
  type ReviewSession,
} from '@clear-a11y/review';
import type { TicketInput, TicketReview } from '@clear-a11y/tickets';

export interface TicketReviewLookup {
  /** `--review-session <path>`; `false` with `--no-review-session`; undefined: look for one. */
  reviewSession?: string | false;
  /** The input file given to `issues`. */
  inputPath: string;
  /** Prints a note for the user. */
  note(text: string): void;
}

/** Where `issues` looks for review sessions of its input: next to it, and the review default. */
export function reviewRoots(inputPath: string): string[] {
  return [
    ...new Set([join(dirname(resolve(inputPath)), 'review'), resolve('.clear-a11y', 'review')]),
  ];
}

const show = (p: string) => {
  const rel = relative(process.cwd(), p);
  return rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel : p;
};

/**
 * The guided-review verdicts `issues` uses (#177), and the issues the tester logged (#182): the
 * session given with --review-session, else the most recently saved session of the same scan in
 * `reviewRoots`. Glue only: sessions are read
 * and matched by `@clear-a11y/review`, and the tickets package decides what the verdicts do.
 */
export function ticketReviewLookup(
  options: TicketReviewLookup,
): ((input: TicketInput) => Promise<TicketReview | undefined>) | undefined {
  if (options.reviewSession === false) return undefined;
  const given = options.reviewSession;
  return async (input) => {
    let chosen: { session: ReviewSession; dir: string } | undefined;
    if (given) {
      chosen = await loadSession(given);
      if (chosen.session.source.scannedAt !== input.finishedAt)
        options.note(
          `Note: review session ${chosen.session.id} reviewed another scan (finished ${chosen.session.source.scannedAt}); its verdicts are used only for findings that have not changed since.\n`,
        );
    } else {
      const found = await findReportSessions(reviewRoots(options.inputPath), input);
      for (const dir of found.unreadable)
        options.note(`Note: skipped ${show(dir)}: not a review session this version can read.\n`);
      chosen = found.sessions[0];
      if (!chosen) return undefined;
      if (found.sessions.length > 1)
        options.note(
          `Note: ${found.sessions.length} review sessions reviewed this scan; using the most recently saved, ${show(chosen.dir)}. Choose another with --review-session.\n`,
        );
    }
    const decided = decidedVerdicts(chosen.session, input.current);
    if (decided.changed.length)
      options.note(
        `Note: ${decided.changed.length} verdict(s) in review session ${decided.session} not used: the finding changed since it was reviewed.\n`,
      );
    // Issues the tester logged (#182): filed only from the scan they were logged on.
    const logged = loggedIssues(chosen.session, input);
    if (logged.otherScan)
      options.note(
        `Note: ${logged.otherScan} issue(s) logged in review session ${logged.session} not filed: the session reviewed another scan. File them with that scan's report.\n`,
      );
    return {
      session: decided.session,
      verdicts: decided.verdicts,
      ...(logged.findings.length ? { logged: logged.findings } : {}),
    };
  };
}
