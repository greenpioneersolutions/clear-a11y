// Seeded barrier: the search field grabs focus on load. Fix: remove autoFocus.
export function SearchBox() {
  return (
    <form role="search" action="/search">
      <label htmlFor="site-search">Search</label>
      <input id="site-search" type="search" name="q" autoFocus />
    </form>
  );
}
