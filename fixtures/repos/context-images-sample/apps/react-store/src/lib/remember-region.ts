// Remembers the chosen region and loads nothing. Imported by RegionJumpOk as its change handler.
export default function rememberRegion(event: { target: { value: string } }) {
  window.localStorage.setItem('region', event.target.value);
}
