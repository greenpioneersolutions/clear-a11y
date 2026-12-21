// A layout route that sets the title for the account section through a shared hook.
import { Outlet } from 'react-router-dom';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

export function AccountLayout() {
  useDocumentTitle('Your account | Sample shop');
  return (
    <main>
      <Outlet />
    </main>
  );
}
