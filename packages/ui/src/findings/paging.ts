export interface PageSlice<T> {
  items: T[];
  /** 1-based, clamped into range. */
  page: number;
  pageCount: number;
  /** 1-based position of the first item shown (0 when the list is empty). */
  start: number;
  /** 1-based position of the last item shown. */
  end: number;
  total: number;
}

export function paginate<T>(list: readonly T[], page: number, size: number): PageSlice<T> {
  const total = list.length;
  const pageCount = Math.max(1, Math.ceil(total / size));
  const wanted = Number.isFinite(page) ? Math.floor(page) : 1;
  const current = Math.min(Math.max(1, wanted), pageCount);
  const from = (current - 1) * size;
  const items = list.slice(from, from + size);
  return {
    items,
    page: current,
    pageCount,
    start: total ? from + 1 : 0,
    end: from + items.length,
    total,
  };
}

/** The 1-based page that holds the item at 0-based `index`. */
export const pageOf = (index: number, size: number): number => Math.floor(index / size) + 1;
