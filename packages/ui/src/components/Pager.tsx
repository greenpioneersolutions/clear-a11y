import type { PageSlice } from '../findings/paging.js';

export interface PagerProps {
  slice: PageSlice<unknown>;
  /** Plural noun for the status line, e.g. "problems". */
  noun: string;
  /** Status text when the list is empty, e.g. "No findings in this tier." */
  empty: string;
  onPage(page: number): void;
}

function statusText({ slice, noun, empty }: Pick<PagerProps, 'slice' | 'noun' | 'empty'>): string {
  if (slice.total === 0) return empty;
  if (slice.pageCount === 1) return `Showing all ${slice.total} ${noun}.`;
  return `Showing ${slice.start}–${slice.end} of ${slice.total} ${noun}`;
}

/**
 * The visible range in one polite live region that is always mounted at the same place, so
 * every change (another page, a narrower tier, an empty list) is announced (WCAG 4.1.3).
 * Previous/Next appear only when there is more than one page. The ends use aria-disabled
 * rather than disabled, so the focused button keeps focus on the last page.
 */
export function Pager({ slice, noun, empty, onPage }: PagerProps) {
  const paged = slice.pageCount > 1;
  const atStart = slice.page <= 1;
  const atEnd = slice.page >= slice.pageCount;
  return (
    <div class="ca-pager">
      {paged ? (
        <button
          type="button"
          aria-disabled={atStart ? 'true' : undefined}
          onClick={() => {
            if (!atStart) onPage(slice.page - 1);
          }}
        >
          Previous page
        </button>
      ) : null}
      <p role="status">{statusText({ slice, noun, empty })}</p>
      {paged ? (
        <button
          type="button"
          aria-disabled={atEnd ? 'true' : undefined}
          onClick={() => {
            if (!atEnd) onPage(slice.page + 1);
          }}
        >
          Next page
        </button>
      ) : null}
    </div>
  );
}
