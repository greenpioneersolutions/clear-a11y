// Barrier: every locale's pages render with lang="en", so German and French pages claim to be English.
import type { ReactNode } from 'react';

export const metadata = { title: 'Sample shop' };

export default function LocaleLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
