import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { LiveReviewSummary, ReviewAnswer, ReviewItem } from '../../shared/api-types.js';
import { errorMessage } from '../api.js';
import { defaultScanId, type ViewProps } from '../app.js';
import { ErrorText, NoScans, ScanPicker, ViewHeading } from '../components/common.js';
import { navigate } from '../router.js';

const ANSWER_LABEL: Record<ReviewAnswer, string> = { yes: 'Yes', no: 'No', skip: 'Skipped' };

/** Alt+Shift+Y / N / S. Never a single character key (WCAG 2.1.4). Uses `code` so layouts agree. */
export function shortcutAnswer(e: KeyboardEvent): ReviewAnswer | undefined {
  if (!e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey) return undefined;
  if (e.code === 'KeyY') return 'yes';
  if (e.code === 'KeyN') return 'no';
  if (e.code === 'KeyS') return 'skip';
  return undefined;
}

/** How many verdicts a live review carried from an earlier review of the same pages (#178). */
export function carriedText(n: number): string {
  return `${n === 1 ? '1 verdict was' : `${n} verdicts were`} carried from an earlier review of these pages, because nothing ${n === 1 ? 'it depends' : 'they depend'} on has changed. To see or change ${n === 1 ? 'it' : 'them'}, press Review live and go back with Previous in the review window.`;
}

export function ReviewView({ api, route, scans, announce }: ViewProps) {
  const scanId = defaultScanId(scans, route.scanId);
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [index, setIndex] = useState(0);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string>();
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const questionRef = useRef<HTMLHeadingElement>(null);
  const [liveRunning, setLiveRunning] = useState(false);
  const [liveMessage, setLiveMessage] = useState<string>();
  const [liveSummary, setLiveSummary] = useState<LiveReviewSummary>();
  const [reload, setReload] = useState(0);

  useEffect(() => {
    setItems([]);
    setLoaded(false);
    setError(undefined);
    if (!scanId) return;
    api.review
      .queue(scanId)
      .then((list) => {
        setItems(list);
        const firstOpen = list.findIndex((i) => !i.answer);
        setIndex(firstOpen === -1 ? 0 : firstOpen);
        setLoaded(true);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [api, scanId, reload]);

  useEffect(() => {
    setLiveMessage(undefined);
    setLiveSummary(undefined);
    return api.review.onLiveProgress((p) => {
      if (p.scanId === scanId) setLiveMessage(p.message);
    });
  }, [api, scanId]);

  const reviewLive = async () => {
    if (!scanId || liveRunning) return;
    setLiveRunning(true);
    setLiveSummary(undefined);
    setError(undefined);
    announce('Opening a browser window for live review.');
    try {
      const summary = await api.review.live(scanId);
      setLiveSummary(summary);
      announce(
        `Live review ended: ${summary.confirmed} confirmed, ${summary.rejected} rejected, ${summary.pending} not reviewed.` +
          (summary.carried ? ` ${carriedText(summary.carried)}` : ''),
      );
      // Live verdicts on needs-review findings are answers here too.
      setReload((n) => n + 1);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLiveRunning(false);
    }
  };

  const current = items[index];
  // Reset the note when the question changes, before the browser paints it. A plain useEffect runs
  // after paint, so a note typed as soon as the question appeared could be wiped.
  useLayoutEffect(() => setNote(current?.answer?.note ?? ''), [current?.findingId]);

  const answered = items.filter((i) => i.answer && i.answer.answer !== 'skip').length;
  const open = items.filter((i) => !i.answer).length;

  const progress = (i: number) =>
    `Question ${i + 1} of ${items.length}. ${answered} answered, ${open} still open.`;

  const goTo = (i: number) => {
    setIndex(i);
    window.setTimeout(() => questionRef.current?.focus(), 0);
  };

  // Previous and Next replace the question in place. Focus moves to its heading, but the progress
  // line sits above the card and is not read from there, so say it too (WCAG 4.1.3), the way view
  // changes focus the view heading and announce the page.
  const page = (i: number) => {
    announce(progress(i));
    goTo(i);
  };

  const answer = async (value: ReviewAnswer) => {
    if (!current || !scanId || saving) return;
    setSaving(true);
    setError(undefined);
    try {
      const saved = await api.review.answer({
        scanId,
        findingId: current.findingId,
        answer: value,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      const next = items.map((i) =>
        i.findingId === current.findingId
          ? {
              ...i,
              answer: {
                answer: saved.answer,
                answeredAt: saved.answeredAt,
                ...(saved.note ? { note: saved.note } : {}),
              },
            }
          : i,
      );
      setItems(next);
      const after = next.findIndex((i, n) => n > index && !i.answer);
      const wrap = after === -1 ? next.findIndex((i) => !i.answer) : after;
      if (wrap === -1) {
        announce(`Saved: ${ANSWER_LABEL[value]}. All questions in this scan have an answer.`);
        goTo(index);
      } else {
        announce(`Saved: ${ANSWER_LABEL[value]}. Next question.`);
        goTo(wrap);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const value = shortcutAnswer(e);
    if (value) {
      e.preventDefault();
      void answer(value);
    }
  };

  return (
    <>
      <ViewHeading>Review questions</ViewHeading>
      <p class="lead">
        Some checks need a person to decide. Your answers are saved on this computer as calibration
        data, never sent anywhere, and never change a finding by themselves.
      </p>
      {!scanId ? (
        <NoScans />
      ) : (
        <div onKeyDown={onKeyDown}>
          <div class="toolbar">
            <ScanPicker
              id="review-scan"
              scans={scans}
              value={scanId}
              onChange={(id) => navigate({ view: 'review', scanId: id })}
            />
          </div>
          <section class="card live-review" aria-labelledby="live-review-heading">
            <h2 id="live-review-heading">Review on the live page</h2>
            <p>
              Opens the scanned pages in a browser window and highlights every finding, not only the
              questions. Agree with Alt+Shift+A, disagree with Alt+Shift+D, and log issues the scan
              missed. Form posts and navigation away are blocked. The audit report is saved with the
              session, and you can stop and pick up later.
            </p>
            <button
              type="button"
              class="button primary"
              aria-disabled={liveRunning ? 'true' : undefined}
              onClick={() => void reviewLive()}
            >
              {liveRunning ? 'Live review is open' : 'Review live'}
            </button>
            {liveMessage ? <p class="hint live-review-status">{liveMessage}</p> : null}
            {liveSummary?.carried ? <p class="hint">{carriedText(liveSummary.carried)}</p> : null}
            {liveSummary ? (
              <p class="hint">
                Audit report saved to <span class="mono break">{liveSummary.auditHtml}</span>
              </p>
            ) : null}
          </section>
          <ErrorText message={error} />
          {loaded && !items.length ? <p>This scan has no questions for you.</p> : null}
          {current ? (
            <>
              <p class="review-progress" id="review-progress">
                {progress(index)}
              </p>
              <section class="card question-card" aria-labelledby="review-question">
                <h2 id="review-question" tabIndex={-1} ref={questionRef}>
                  {current.question}
                </h2>
                <dl class="facts">
                  <dt>What we found</dt>
                  <dd>{current.message}</dd>
                  <dt>Element</dt>
                  <dd class="mono break">{current.selector}</dd>
                  <dt>Page</dt>
                  <dd class="mono break">{current.pageUrl}</dd>
                  <dt>WCAG</dt>
                  <dd>
                    {current.criteria.length
                      ? current.criteria.map((c) => `${c.sc} ${c.title}`).join(', ')
                      : 'Best practice'}
                  </dd>
                </dl>
                {current.answer ? (
                  <p class="saved-answer">
                    Your answer: <strong>{ANSWER_LABEL[current.answer.answer]}</strong>. Answer
                    again to change it.
                  </p>
                ) : null}
                <div class="field">
                  <label for="review-note">Note (optional)</label>
                  <textarea
                    id="review-note"
                    rows={3}
                    value={note}
                    maxLength={2000}
                    onInput={(e) => setNote((e.currentTarget as HTMLTextAreaElement).value)}
                  />
                </div>
                <div class="answer-buttons" role="group" aria-label="Answer">
                  <button
                    type="button"
                    class="button primary"
                    disabled={saving}
                    aria-keyshortcuts="Alt+Shift+Y"
                    onClick={() => answer('yes')}
                  >
                    Yes
                  </button>
                  <button
                    type="button"
                    class="button primary"
                    disabled={saving}
                    aria-keyshortcuts="Alt+Shift+N"
                    onClick={() => answer('no')}
                  >
                    No
                  </button>
                  <button
                    type="button"
                    class="button"
                    disabled={saving}
                    aria-keyshortcuts="Alt+Shift+S"
                    onClick={() => answer('skip')}
                  >
                    Skip
                  </button>
                </div>
                <p class="hint">
                  Keyboard shortcuts: Alt+Shift+Y answers Yes, Alt+Shift+N answers No, Alt+Shift+S
                  skips.
                </p>
              </section>
              <nav class="pager" aria-label="Questions">
                <button
                  type="button"
                  class="button"
                  disabled={index === 0}
                  onClick={() => page(index - 1)}
                >
                  Previous question
                </button>
                <button
                  type="button"
                  class="button"
                  disabled={index >= items.length - 1}
                  onClick={() => page(index + 1)}
                >
                  Next question
                </button>
              </nav>
            </>
          ) : null}
        </div>
      )}
    </>
  );
}
