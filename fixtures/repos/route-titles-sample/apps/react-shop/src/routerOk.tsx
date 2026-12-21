// Correct pattern: the root layout copies each route's handle.title into document.title.
import { createBrowserRouter } from 'react-router-dom';
import { RootLayout } from './layouts/RootLayout';
import { Cart } from './pages/Cart';
import { Home } from './pages/Home';

export const routerOk = createBrowserRouter([
  {
    path: '/',
    element: <RootLayout />,
    children: [
      { index: true, element: <Home /> },
      { path: 'cart', element: <Cart />, handle: { title: 'Cart | Sample shop' } },
    ],
  },
]);
