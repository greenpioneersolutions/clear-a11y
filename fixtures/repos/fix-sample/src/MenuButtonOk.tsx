// Correct pattern: a button toggles the menu. Must produce no findings.
export function MenuButtonOk({ onToggle }: { onToggle: () => void }) {
  return (
    <button type="button" className="menu-button" onClick={onToggle}>
      Menu
    </button>
  );
}
