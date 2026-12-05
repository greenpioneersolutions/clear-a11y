// Seeded barrier: an <a> without href used as a button: not focusable, not keyboard operable.
// Fix: a real <button>.
export function MenuButton({ onToggle }: { onToggle: () => void }) {
  return (
    <a className="menu-button" onClick={onToggle}>
      Menu
    </a>
  );
}
