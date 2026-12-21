// Seeded barrier: a Next.js Pages Router document with no lang on <Html>, in an app that
// doesn't configure i18n, so Next.js doesn't add one either.
import { Head, Html, Main, NextScript } from 'next/document';

export default function NextDocument() {
  return (
    <Html>
      <Head />
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
