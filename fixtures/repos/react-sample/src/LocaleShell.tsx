// Seeded barrier: the shell's lang uses an underscore, the way locale libraries print it,
// which isn't a valid language tag.
import type { ReactNode } from 'react';

export function LocaleShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en_US">
      <body>{children}</body>
    </html>
  );
}
