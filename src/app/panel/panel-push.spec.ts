import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { PanelComponent } from './panel.component';
import { PushBeamsAdminService } from '../admin-notificaciones/push-beams-admin.service';

afterEach(() => vi.unstubAllGlobals());

describe('Cierre de sesión y avisos del Administrador', () => {
  for (const falla of [false, true]) {
    it(`desvincula antes de limpiar la sesión y no bloquea el cierre cuando stop ${falla ? 'falla' : 'funciona'}`, async () => {
      const orden: string[] = [];
      const push = {
        estado: signal('activo'), error: signal(''),
        desactivar: vi.fn(async () => { orden.push('stop'); if (falla) throw new Error('stop simulado'); }),
        comprobarPermiso: vi.fn(async () => undefined),
      };
      TestBed.configureTestingModule({ providers: [{ provide: PushBeamsAdminService, useValue: push }] });
      vi.stubGlobal('fetch', vi.fn(async (ruta: string) => {
        if (ruta === '/api/admin/sesion') {
          if (orden.includes('login')) { orden.push('delete'); return new Response(null, { status: 204 }); }
          orden.push('login');
          return new Response(JSON.stringify({ token: 'ficticio' }), { status: 200 });
        }
        if (ruta === '/api/admin/catalogo') return new Response(JSON.stringify({ categorias: [], productos: [] }), { status: 200 });
        return new Response(JSON.stringify({ datos: [], paginacion: { pagina: 1, limite: 1, total: 0 }, no_leidas: 0 }), { status: 200 });
      }));
      const fixture = TestBed.createComponent(PanelComponent);
      fixture.componentInstance.intro.set(false);
      fixture.detectChanges();
      const formulario = (fixture.nativeElement as HTMLElement).querySelector('.formulario-acceso form') as HTMLFormElement;
      (formulario.elements.namedItem('correo') as HTMLInputElement).value = 'admin@example.invalid';
      (formulario.elements.namedItem('contrasena') as HTMLInputElement).value = 'ficticia';
      formulario.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await vi.waitFor(() => expect(fixture.componentInstance.autenticado()).toBe(true));
      fixture.componentInstance.salir();
      await vi.waitFor(() => expect(fixture.componentInstance.autenticado()).toBe(false));
      expect(orden.indexOf('stop')).toBeLessThan(orden.indexOf('delete'));
      expect(fixture.componentInstance.credencialPedidos()).toBe('');
    });
  }
});
