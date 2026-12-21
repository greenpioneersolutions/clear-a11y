// Barrier (3.2.1): tabbing onto the link opens the size guide in a new window.
export function HelpLink() {
  const openSizeGuide = () => {
    window.open('/help/sizes', 'size-guide');
  };
  return (
    <p>
      Not sure of your size?{' '}
      <a href="/help/sizes" onFocus={openSizeGuide}>
        Read the size guide
      </a>
    </p>
  );
}
