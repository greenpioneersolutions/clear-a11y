import type { PageSlice } from '../findings/paging.js';

export interface PagerProps {
  slice: PageSlice<unknown>;
  /** Plural noun for the status line, e.g. "problems". */
  noun: string;
  onPage(page: number): void;
}

/**
 * Previous/Next buttons with the visible range in a polite live region. The ends use
 * aria-disabled rather than disabled, so the focused button keeps focus on the last page.
 */
export function Pager({ slice, noun, onPage }: PagerProps) {
  if (slice.total === 0) return null;
  if (slice.pageCount === 1) {
    return (
      <p class="ca-meta">
        Showing all {slice.total} {noun}.
      </p>
    );
  }
  const atStart = slice.page <= 1;
  const atEnd = slice.page >= slice.pageCount;
  return (
    <div class="ca-pager">
      <button
        type="button"
        aria-disabled={atStart ? 'true' : undefined}
        onClick={() => {
          if (!atStart) onPage(slice.page - 1);
        }}
      >
        Previous page
      </button>
      <p role="status">
        Showing {slice.start}–{slice.end} of {slice.total} {noun}
      </p>
      <button
        type="button"
        aria-disabled={atEnd ? 'true' : undefined}
        onClick={() => {
          if (!atEnd) onPage(slice.page + 1);
        }}
      >
        Next page
      </button>
    </div>
  );
}
