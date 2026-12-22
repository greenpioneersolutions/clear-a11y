import { useState } from 'react';

// Correct pattern: the box filters the list in place, and the URL only keeps the filter in step.
export function StockFilterOk({ router, items }) {
  const [inStock, setInStock] = useState(false);
  const shown = inStock ? items.filter((item) => item.stock > 0) : items;
  return (
    <section aria-label="Results">
      <label>
        <input
          type="checkbox"
          checked={inStock}
          onChange={(event) => {
            setInStock(event.target.checked);
            router.replace({ query: { inStock: event.target.checked } });
          }}
        />
        Only show items in stock
      </label>
      <p>{shown.length} items</p>
    </section>
  );
}
