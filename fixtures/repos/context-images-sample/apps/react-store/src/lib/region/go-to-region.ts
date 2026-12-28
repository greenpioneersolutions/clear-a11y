// Loads the chosen region's shop. RegionJump uses it as its change handler, through ./index.ts.
export function goToRegion(event: { target: { value: string } }) {
  window.location.assign(`/regions/${encodeURIComponent(event.target.value)}`);
}
