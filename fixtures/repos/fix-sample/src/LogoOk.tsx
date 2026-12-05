// Correct pattern: the image's alt text names the link. Must produce no findings.
export function LogoOk() {
  return (
    <a href="/" className="logo">
      <img src="/logo.svg" alt="Acme home" width={120} height={32} />
    </a>
  );
}
