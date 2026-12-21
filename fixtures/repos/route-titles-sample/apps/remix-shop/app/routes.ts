import { type RouteConfig, index, route } from '@react-router/dev/routes';

export default [
  index('routes/home.tsx'),
  route('cart', 'routes/cart.tsx'),
  route('account', 'routes/account.tsx', [index('routes/account-home.tsx')]),
] satisfies RouteConfig;
