// Correct pattern: the route module exports meta with a title.
export const meta = () => [{ title: 'Home | Trail Shop' }];

export default function Home() {
  return (
    <main>
      <h1>Trail Shop</h1>
    </main>
  );
}
