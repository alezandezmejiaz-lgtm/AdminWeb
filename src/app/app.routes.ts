import { inject } from '@angular/core';
import { Router, Routes } from '@angular/router';
import { SessionService } from './session.service';

export const routes: Routes = [
  { path: 'acceso', loadComponent: () => import('./login.component').then(m => m.LoginComponent) },
  {
    path: '',
    canActivateChild: [async () => {
      const session = inject(SessionService);
      const router = inject(Router);
      return await session.verify() ? true : router.createUrlTree(['/acceso']);
    }],
    loadComponent: () => import('./workspace.component').then(m => m.WorkspaceComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      { path: ':section', loadComponent: () => import('./section.component').then(m => m.SectionComponent) }
    ]
  },
  { path: '**', redirectTo: '' }
];
