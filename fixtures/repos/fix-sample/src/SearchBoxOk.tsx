// Correct pattern: focus starts at the top of the page; the field waits for the user. Must produce no findings.
export function SearchBoxOk() {
  return (
    <form role="search" action="/search">
      <label htmlFor="site-search-ok">Search</label>
      <input id="site-search-ok" type="search" name="q" />
    </form>
  );
}
