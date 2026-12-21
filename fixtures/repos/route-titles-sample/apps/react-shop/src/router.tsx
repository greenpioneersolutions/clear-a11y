// Route table with one seeded barrier (/cart). The other routes get their titles from their
// components, a lazily loaded route module and a parent layout.
import { createBrowserRouter } from 'react-router-dom';
import { AccountLayout } from './layouts/AccountLayout';
import { AccountHome } from './pages/AccountHome';
import { AccountOrders } from './pages/AccountOrders';
import { Cart } from './pages/Cart';
import { Home } from './pages/Home';

export const router = createBrowserRouter([
  { path: '/', element: <Home /> },
  // Seeded barrier: neither the route nor Cart sets a title.
  { path: '/cart', element: <Cart /> },
  { path: '/help', lazy: () => import('./pages/Help') },
  {
    path: '/account',
    element: <AccountLayout />,
    children: [
      { index: true, element: <AccountHome /> },
      { path: 'orders', element: <AccountOrders /> },
    ],
  },
]);
