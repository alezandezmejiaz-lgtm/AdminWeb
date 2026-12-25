import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PanelComponent } from './panel.component';

const json = (v: object, estado = 200) => new Response(JSON.stringify(v), { status: estado });
afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

describe('Navegación del panel hacia IVA y costos', () => {
  it('muestra el enlace «IVA y costos», abre /iva con los productos del catálogo y vuelve al acceso ante un 401', async () => {
    const productos = [{ id: '7', idCategoria: '1', categoria: 'Licores', nombre: 'Producto de prueba', precio: 10, activo: true, stock: 3, minimo: 1 }];
    const solicitar = vi.fn(async (ruta: string) => ruta === '/api/admin/sesion' ? json({ token: 'ficticio' }) : ruta === '/api/admin/catalogo' ? json({ categorias: [], productos }) : ruta === '/api/admin/iva/tarifas' ? json({ error: 'sesion_no_valida' }, 401) : json({ no_leidas: 0 }));
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(PanelComponent);
    fixture.componentInstance.intro.set(false);
    fixture.detectChanges();
    const formulario = fixture.nativeElement.querySelector('.formulario-acceso form') as HTMLFormElement;
    (formulario.elements.namedItem('correo') as HTMLInputElement).value = 'admin@example.invalid';
    (formulario.elements.namedItem('contrasena') as HTMLInputElement).value = 'ficticia';
    formulario.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.autenticado()).toBe(true); });
    expect(fixture.nativeElement.textContent).toContain('IVA y costos');
    expect(fixture.componentInstance.productosIva()).toEqual([{ id: '7', name: 'Producto de prueba' }]);
    fixture.componentInstance.ir('iva');
    fixture.detectChanges();
    expect(window.location.pathname).toBe('/iva');
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.autenticado()).toBe(false); });
    expect(fixture.componentInstance.credencialPedidos()).toBe('');
    expect(fixture.nativeElement.querySelector('app-admin-iva')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Inicie sesión nuevamente');
  });

  it('bloquea la navegación mientras se confirma una operación de IVA o costo', async () => {
    const solicitar = vi.fn(async (ruta: string) => ruta === '/api/admin/sesion' ? json({ token: 'ficticio' }) : ruta === '/api/admin/catalogo' ? json({ categorias: [], productos: [] }) : ruta === '/api/admin/iva/tarifas' ? json({ datos: [] }) : json({ no_leidas: 0 }));
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(PanelComponent);
    fixture.componentInstance.intro.set(false);
    fixture.detectChanges();
    const formulario = fixture.nativeElement.querySelector('.formulario-acceso form') as HTMLFormElement;
    (formulario.elements.namedItem('correo') as HTMLInputElement).value = 'admin@example.invalid';
    (formulario.elements.namedItem('contrasena') as HTMLInputElement).value = 'ficticia';
    formulario.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.autenticado()).toBe(true); });
    fixture.componentInstance.ir('iva');
    fixture.detectChanges();
    fixture.componentInstance.pedidoOcupado.set(true);
    fixture.detectChanges();
    fixture.componentInstance.ir('catalogo');
    expect(window.location.pathname).toBe('/iva');
  });
});
