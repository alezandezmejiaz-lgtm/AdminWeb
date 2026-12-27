import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PanelComponent } from './panel.component';

const json = (v: object, estado = 200) => new Response(JSON.stringify(v), { status: estado });
beforeEach(() => { window.history.replaceState(null, '', '/'); });
afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

describe('Navegación del panel y sesión de reportes con dobles HTTP', () => {
  it('abre /dashboard y /reportes tras iniciar sesión; 401 borra el token y vuelve al acceso', async () => {
    const solicitar = vi.fn(async (ruta: string) => ruta === '/api/admin/sesion' ? json({ token: 'ficticio' }) : ruta === '/api/admin/catalogo' ? json({ categorias: [], productos: [] }) : ruta === '/api/admin/productos-destacados' ? json({ ids: [] }) : json({ error: 'sesion_no_valida' }, 401));
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(PanelComponent);
    fixture.componentInstance.intro.set(false);
    fixture.detectChanges();
    const formulario = fixture.nativeElement.querySelector('.formulario-acceso form') as HTMLFormElement;
    (formulario.elements.namedItem('correo') as HTMLInputElement).value = 'admin@example.invalid';
    (formulario.elements.namedItem('contrasena') as HTMLInputElement).value = 'ficticia';
    formulario.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.autenticado(), fixture.componentInstance.error()).toBe(true); }, { timeout: 5000, interval: 25 });
    expect(fixture.nativeElement.textContent).toContain('Dashboard');
    expect(fixture.nativeElement.textContent).toContain('Reportes');
    fixture.componentInstance.ir('dashboard');
    fixture.detectChanges();
    expect(window.location.pathname).toBe('/dashboard');
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.autenticado()).toBe(false); }, { timeout: 5000, interval: 25 });
    expect(fixture.componentInstance.credencialPedidos()).toBe('');
    expect(fixture.nativeElement.querySelector('app-admin-dashboard')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Inicie sesión nuevamente');
    expect(solicitar.mock.calls.some(([ruta]) => ruta.startsWith('/api/admin/reportes/dashboard?'))).toBe(true);
  }, 15000);
  it('desvincula Reportes ante 401 sin perder sesión por un simple 403', async () => {
    let estado = 403;
    const solicitar = vi.fn(async (ruta: string) => ruta === '/api/admin/sesion' ? json({ token: 'ficticio' }) : ruta === '/api/admin/catalogo' ? json({ categorias: [], productos: [] }) : ruta === '/api/admin/productos-destacados' ? json({ ids: [] }) : json({ error: estado === 403 ? 'sin_permiso' : 'sesion_no_valida' }, estado));
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(PanelComponent);
    fixture.componentInstance.intro.set(false);
    fixture.detectChanges();
    const formulario = fixture.nativeElement.querySelector('.formulario-acceso form') as HTMLFormElement;
    (formulario.elements.namedItem('correo') as HTMLInputElement).value = 'admin@example.invalid';
    (formulario.elements.namedItem('contrasena') as HTMLInputElement).value = 'ficticia';
    formulario.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.autenticado(), fixture.componentInstance.error()).toBe(true); }, { timeout: 5000, interval: 25 });
    fixture.componentInstance.ir('reportes');
    fixture.detectChanges();
    expect(window.location.pathname).toBe('/reportes');
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.nativeElement.textContent).toContain('No tiene permiso'); }, { timeout: 5000, interval: 25 });
    expect(fixture.componentInstance.autenticado()).toBe(true);
    estado = 401;
    fixture.componentInstance.ir('dashboard');
    fixture.detectChanges();
    fixture.componentInstance.ir('reportes');
    fixture.detectChanges();
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.autenticado()).toBe(false); }, { timeout: 5000, interval: 25 });
    expect(fixture.componentInstance.credencialPedidos()).toBe('');
  }, 15000);
});
