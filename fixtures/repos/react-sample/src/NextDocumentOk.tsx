// Correct pattern: <Html> names the page's language.
import { Head, Html, Main, NextScript } from 'next/document';

export default function NextDocumentOk() {
  return (
    <Html lang="en">
      <Head />
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
