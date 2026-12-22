// Correct pattern: next/head puts the page's title in the document head.
import Head from 'next/head';

export default function LegacyContactPage() {
  return (
    <main>
      <Head>
        <title>Contact | Sample shop</title>
      </Head>
      <h1>Contact</h1>
    </main>
  );
}
