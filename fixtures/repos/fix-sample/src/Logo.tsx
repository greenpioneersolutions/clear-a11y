// Seeded barrier: the logo link's only content is an image without alt text, so the link has no name.
// Fix: alt text that says where the link goes.
export function Logo() {
  return (
    <a href="/" className="logo">
      <img src="/logo.svg" width={120} height={32} />
    </a>
  );
}
