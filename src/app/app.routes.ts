import { Routes } from '@angular/router';
import { PanelComponent } from './panel/panel.component';

export const routes: Routes = [
  { path: '', component: PanelComponent },
  { path: 'usuarios', component: PanelComponent },
  { path: 'inventario', component: PanelComponent },
  { path: 'configuracion', component: PanelComponent },
  { path: 'clientes', component: PanelComponent },
  { path: 'dashboard', component: PanelComponent },
  { path: 'reportes', component: PanelComponent },
  { path: 'pagos', component: PanelComponent },
  { path: 'notificaciones', component: PanelComponent },
  { path: 'iva', component: PanelComponent },
  { path: 'ventas', component: PanelComponent },
  { path: 'perdidas', component: PanelComponent },
  { path: 'gastos', component: PanelComponent },
  { path: 'soporte', component: PanelComponent },
  { path: 'asistentes', component: PanelComponent },
  { path: '**', redirectTo: '' },
];
