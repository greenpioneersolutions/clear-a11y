// Correct pattern: a parent route's head title covers its child routes.
import { createFileRoute, Outlet } from '@tanstack/react-router';

export const Route = createFileRoute('/posts')({
  head: () => ({ meta: [{ title: 'Trail notes | Trail Shop' }] }),
  component: Posts,
});

function Posts() {
  return (
    <main>
      <h1>Trail notes</h1>
      <Outlet />
    </main>
  );
}
