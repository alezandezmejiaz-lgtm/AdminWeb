import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PanelComponent } from './panel.component';

const json = (v: object, estado = 200) => new Response(JSON.stringify(v), { status: estado });
beforeEach(() => { window.history.replaceState(null, '', '/'); });
afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

describe('Navegación del panel y sesión de Pagos por verificar con dobles HTTP', () => {
  it('abre /pagos tras iniciar sesión y vuelve al acceso ante un 401 de la bandeja', async () => {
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
    expect(fixture.nativeElement.textContent).toContain('Pagos por verificar');
    fixture.componentInstance.ir('pagos');
    fixture.detectChanges();
    expect(window.location.pathname).toBe('/pagos');
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.autenticado()).toBe(false); }, { timeout: 5000, interval: 25 });
    expect(fixture.componentInstance.credencialPedidos()).toBe('');
    expect(fixture.nativeElement.querySelector('app-admin-pagos')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Inicie sesión nuevamente');
  }, 15000);

  it('bloquea la navegación mientras una decisión de pago está en curso', async () => {
    const solicitar = vi.fn(async (ruta: string) => ruta === '/api/admin/sesion' ? json({ token: 'ficticio' }) : ruta === '/api/admin/catalogo' ? json({ categorias: [], productos: [] }) : ruta === '/api/admin/productos-destacados' ? json({ ids: [] }) : json({ datos: [], paginacion: { pagina: 1, limite: 20, total: 0 } }));
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(PanelComponent);
    fixture.componentInstance.intro.set(false);
    fixture.detectChanges();
    const formulario = fixture.nativeElement.querySelector('.formulario-acceso form') as HTMLFormElement;
    (formulario.elements.namedItem('correo') as HTMLInputElement).value = 'admin@example.invalid';
    (formulario.elements.namedItem('contrasena') as HTMLInputElement).value = 'ficticia';
    formulario.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.autenticado(), fixture.componentInstance.error()).toBe(true); }, { timeout: 5000, interval: 25 });
    fixture.componentInstance.ir('pagos');
    fixture.detectChanges();
    fixture.componentInstance.pedidoOcupado.set(true);
    fixture.detectChanges();
    const botonCatalogo = Array.from(fixture.nativeElement.querySelectorAll('nav button')).find((b) => (b as HTMLButtonElement).textContent?.includes('Catálogo')) as HTMLButtonElement;
    expect(botonCatalogo.disabled).toBe(true);
    fixture.componentInstance.ir('catalogo');
    fixture.detectChanges();
    expect(window.location.pathname).toBe('/pagos');
  }, 15000);
});
