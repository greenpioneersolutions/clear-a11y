// Correct pattern: a real button gets focus, Enter and Space for free. Must produce no findings.
export function TileOk({ title, onOpen }: { title: string; onOpen: () => void }) {
  return (
    <button type="button" className="tile" onClick={onOpen}>
      {title}
    </button>
  );
}
