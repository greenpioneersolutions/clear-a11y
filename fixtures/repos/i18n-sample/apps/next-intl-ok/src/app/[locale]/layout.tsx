// Correct pattern: lang comes from the locale segment of the route.
import type { ReactNode } from 'react';

export const metadata = { title: 'Sample shop' };

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  return (
    <html lang={locale}>
      <body>{children}</body>
    </html>
  );
}
