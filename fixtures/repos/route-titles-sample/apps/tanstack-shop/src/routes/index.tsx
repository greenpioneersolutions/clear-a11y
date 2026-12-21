// Correct pattern: the route's head sets a title.
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/')({
  head: () => ({ meta: [{ title: 'Home | Trail Shop' }] }),
  component: Home,
});

function Home() {
  return (
    <main>
      <h1>Trail Shop</h1>
    </main>
  );
}
