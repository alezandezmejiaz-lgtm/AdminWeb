import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { SessionService } from './session.service';

@Component({
  standalone: true,
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  template: `
    <div class="workspace">
      <aside class="sidebar" aria-label="Navegación administrativa">
        <div class="brand"><img src="logo-licoreria-junin-currinchero.png" alt="" /><div><strong>JUNÍN<br />CURRINCHERO</strong><span>ADMINISTRACIÓN</span></div></div>
        <div class="side-label">GENERAL</div>
        <nav aria-label="Secciones del panel">
          @for (item of sections; track item.path) {
            <a [routerLink]="'/' + item.path" routerLinkActive="active" [attr.aria-label]="item.label" [attr.aria-disabled]="item.available ? null : 'true'" [class.unavailable]="!item.available" (click)="preventUnavailable($event, item.available)">
              <span class="nav-icon" aria-hidden="true">{{ item.icon }}</span>{{ item.label }}
              @if (!item.available) { <span class="nav-pending">Próx.</span> }
            </a>
          }
        </nav>
        <div class="sidebar-foot"><span class="sidebar-dot"></span> Panel administrativo <small>Licorería Junín Currinchero</small></div>
      </aside>
      <div class="workspace-body">
        <header class="topbar"><div><span class="eyebrow">ÁREA ADMINISTRATIVA</span><span class="topbar-name">Licorería Junín Currinchero</span></div>
          <div class="account"><span class="avatar" aria-hidden="true">{{ session.user()?.nombreCompleto?.charAt(0) || 'A' }}</span><span class="account-name">{{ session.user()?.nombreCompleto }}<small>Administrador</small></span>
            <button class="button subtle" type="button" (click)="logout()" [disabled]="busy()">Cerrar sesión</button></div></header>
        @if (error()) { <p class="message error shell-error" role="alert">{{ error() }}</p> }
        <router-outlet />
      </div>
    </div>
  `
})
export class WorkspaceComponent {
  readonly session = inject(SessionService);
  private readonly router = inject(Router);
  readonly error = signal('');
  readonly busy = signal(false);
  readonly sections = [
    { path: 'dashboard', label: 'Dashboard', icon: '◫', available: true },
    { path: 'productos', label: 'Productos', icon: '▦', available: true },
    { path: 'categorias', label: 'Categorías', icon: '▤', available: true },
    { path: 'inventario', label: 'Inventario', icon: '◈', available: true },
    { path: 'pedidos', label: 'Pedidos', icon: '▣', available: false },
    { path: 'ventas', label: 'Ventas', icon: '▥', available: false },
    { path: 'clientes', label: 'Clientes', icon: '♙', available: false },
    { path: 'usuarios', label: 'Usuarios y permisos', icon: '♧', available: true },
    { path: 'reportes', label: 'Reportes', icon: '▧', available: false },
    { path: 'configuracion', label: 'Configuración', icon: '⚙', available: false },
    { path: 'atencion', label: 'Atención al cliente', icon: '◌', available: false }
  ];
  preventUnavailable(event: Event, available: boolean): void { if (!available) event.preventDefault(); }
  async logout(): Promise<void> {
    this.busy.set(true); this.error.set('');
    try { await this.session.logout(); await this.router.navigateByUrl('/acceso'); }
    catch (error) { this.error.set((error instanceof Error ? error.message : 'Error al cerrar sesión.') + ' La sesión no se confirmó cerrada en el servidor.'); }
    finally { this.busy.set(false); }
  }
}
