// Routes with one seeded barrier (orders). The others get their title from the route, a parent
// route or the component's Title service.
import { Routes } from '@angular/router';
import { HomeComponent } from './home.component';
import { OrdersComponent } from './orders.component';
import { ProfileComponent } from './profile.component';
import { SupportComponent } from './support.component';

export const routes: Routes = [
  { path: '', component: HomeComponent, title: 'Home | Sample shop' },
  // Seeded barrier: no title on the route, and OrdersComponent doesn't set one.
  { path: 'orders', component: OrdersComponent },
  { path: 'support', component: SupportComponent },
  {
    path: 'account',
    title: 'Your account | Sample shop',
    children: [{ path: 'profile', component: ProfileComponent }],
  },
  {
    path: 'admin',
    loadChildren: () => import('./admin/admin.routes').then((m) => m.ADMIN_ROUTES),
  },
];
