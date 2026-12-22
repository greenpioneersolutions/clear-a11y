// Correct pattern: the home page exports metadata with its own title.
export const metadata = { title: 'Home | Sample shop' };

export default function HomePage() {
  return (
    <main>
      <h1>Welcome</h1>
    </main>
  );
}
