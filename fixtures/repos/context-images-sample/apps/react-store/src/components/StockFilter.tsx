// Barrier (3.2.2): ticking the box submits the filter form, which reloads the page.
export function StockFilter() {
  return (
    <form action="/search" method="get">
      <label>
        <input
          type="checkbox"
          name="in-stock"
          onChange={(event) => event.target.form.submit()}
        />
        Only show items in stock
      </label>
    </form>
  );
}
