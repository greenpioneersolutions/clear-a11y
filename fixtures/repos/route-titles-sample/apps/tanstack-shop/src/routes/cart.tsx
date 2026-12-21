// Seeded barrier: no head title here or on the root route, so /cart has no page title.
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/cart')({
  component: Cart,
});

function Cart() {
  return (
    <main>
      <h1>Your cart</h1>
    </main>
  );
}
