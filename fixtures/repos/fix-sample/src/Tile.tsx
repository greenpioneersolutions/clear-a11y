// Seeded barrier: a clickable <div> with no keyboard support. Fix: make it a real <button>.
export function Tile({ title, onOpen }: { title: string; onOpen: () => void }) {
  return (
    <div className="tile" onClick={onOpen}>
      {title}
    </div>
  );
}
