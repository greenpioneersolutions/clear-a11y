import { goToRegion } from '../lib/region';

// Barrier (3.2.2): the imported change handler loads the region's shop as soon as it is chosen.
export function RegionJump() {
  return (
    <label>
      Shop in another region
      <select onChange={goToRegion}>
        <option value="europe">Europe</option>
        <option value="americas">Americas</option>
        <option value="asia">Asia</option>
      </select>
    </label>
  );
}
