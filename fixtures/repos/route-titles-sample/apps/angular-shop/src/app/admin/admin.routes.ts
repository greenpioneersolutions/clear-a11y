// Correct pattern: lazily loaded child routes, each with a title.
import { Routes } from '@angular/router';
import { AdminUsersComponent } from './admin-users.component';

export const ADMIN_ROUTES: Routes = [
  { path: '', component: AdminUsersComponent, title: 'Users | Admin' },
  {
    path: 'audit',
    loadComponent: () => import('./audit.component').then((m) => m.AuditComponent),
    title: 'Audit log | Admin',
  },
];
