// Correct pattern: a parent route's meta covers its child routes.
import { Outlet } from 'react-router';

export const meta = () => [{ title: 'Your account | Trail Shop' }];

export default function Account() {
  return (
    <main>
      <h1>Your account</h1>
      <Outlet />
    </main>
  );
}
