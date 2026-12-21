// Correct pattern: a valid language tag, with a hyphen.
import type { ReactNode } from 'react';

export function LocaleShellOk({ children }: { children: ReactNode }) {
  return (
    <html lang="en-US">
      <body>{children}</body>
    </html>
  );
}
