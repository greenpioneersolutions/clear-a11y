import { useState } from 'react';

// Correct pattern: focus only shows a hint; the size guide opens when the link is followed.
export function HelpLinkOk() {
  const [hint, setHint] = useState(false);
  return (
    <p>
      Not sure of your size?{' '}
      <a href="/help/sizes" onFocus={() => setHint(true)} onBlur={() => setHint(false)}>
        Read the size guide
      </a>
      {hint && <span> (measurements for every brand)</span>}
    </p>
  );
}
