import rememberRegion from '../lib/remember-region';

// Correct pattern: the imported change handler only remembers the choice; the Go button loads the shop.
export function RegionJumpOk() {
  return (
    <form action="/regions" method="get">
      <label>
        Shop in another region
        <select name="region" onChange={rememberRegion}>
          <option value="europe">Europe</option>
          <option value="americas">Americas</option>
          <option value="asia">Asia</option>
        </select>
      </label>
      <button type="submit">Go to region</button>
    </form>
  );
}
