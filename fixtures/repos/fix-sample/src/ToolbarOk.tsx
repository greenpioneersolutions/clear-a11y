// Correct pattern: buttons follow the visual order, no tabIndex. Must produce no findings.
export function ToolbarOk({ onSave }: { onSave: () => void }) {
  return (
    <div className="toolbar">
      <button type="button">Undo</button>
      <button type="button" onClick={onSave}>
        Save
      </button>
    </div>
  );
}
