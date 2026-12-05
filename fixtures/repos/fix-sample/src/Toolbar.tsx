// Seeded barrier: a positive tabIndex pulls Save ahead of everything else in the Tab order.
// Fix: drop tabIndex so Save follows the visual order.
export function Toolbar({ onSave }: { onSave: () => void }) {
  return (
    <div className="toolbar">
      <button type="button">Undo</button>
      <button type="button" onClick={onSave} tabIndex={2}>
        Save
      </button>
    </div>
  );
}
