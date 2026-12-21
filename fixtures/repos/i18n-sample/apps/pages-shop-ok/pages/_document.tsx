// Correct pattern: no lang on <Html>, so Next.js sets it from the active locale in next.config.js.
import { Head, Html, Main, NextScript } from 'next/document';

export default function Document() {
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
