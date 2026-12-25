import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PanelComponent } from './panel.component';

const json = (v: object, estado = 200) => new Response(JSON.stringify(v), { status: estado });
afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

async function entrar(solicitar: typeof fetch) {
  vi.stubGlobal('fetch', solicitar);
  const fixture = TestBed.createComponent(PanelComponent);
  fixture.componentInstance.intro.set(false);
  fixture.detectChanges();
  const formulario = fixture.nativeElement.querySelector('.formulario-acceso form') as HTMLFormElement;
  (formulario.elements.namedItem('correo') as HTMLInputElement).value = 'admin@example.invalid';
  (formulario.elements.namedItem('contrasena') as HTMLInputElement).value = 'ficticia';
  formulario.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.autenticado()).toBe(true); });
  return fixture;
}

const productos = [
  { id: '7', idCategoria: '1', categoria: 'Licores', nombre: 'Producto de prueba', precio: 3.5, activo: true, stock: 3, minimo: 1 },
  { id: '8', idCategoria: '1', categoria: 'Licores', nombre: 'Producto inactivo', precio: 2, activo: false, stock: 3, minimo: 1 },
];

describe('Navegación del panel hacia Ventas, Pérdidas y Gastos de domicilio', () => {
  it('muestra los tres enlaces y abre cada ruta con los datos autorizados del catálogo', async () => {
    const solicitar = vi.fn(async (ruta: string) => ruta === '/api/admin/sesion' ? json({ token: 'ficticio' }) : ruta === '/api/admin/catalogo' ? json({ categorias: [], productos }) : json({ no_leidas: 0 }));
    const fixture = await entrar(solicitar as typeof fetch);
    const texto = fixture.nativeElement.textContent as string;
    expect(texto).toContain('Ventas');
    expect(texto).toContain('Pérdidas');
    expect(texto).toContain('Gastos de domicilio');
    expect(fixture.componentInstance.productosVenta()).toEqual([{ id: '7', name: 'Producto de prueba', precio: '3.50' }]);
    fixture.componentInstance.ir('ventas');
    fixture.detectChanges();
    expect(window.location.pathname).toBe('/ventas');
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.nativeElement.querySelector('app-admin-ventas')).not.toBeNull(); });
    fixture.componentInstance.ir('perdidas');
    fixture.detectChanges();
    expect(window.location.pathname).toBe('/perdidas');
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.nativeElement.querySelector('app-admin-perdidas')).not.toBeNull(); });
    fixture.componentInstance.ir('gastos');
    fixture.detectChanges();
    expect(window.location.pathname).toBe('/gastos');
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.nativeElement.querySelector('app-admin-gastos')).not.toBeNull(); });
  });

  it('vuelve al acceso ante un 401 de gastos y bloquea la navegación mientras se confirma', async () => {
    const solicitar = vi.fn(async (ruta: string) => ruta === '/api/admin/sesion' ? json({ token: 'ficticio' }) : ruta === '/api/admin/catalogo' ? json({ categorias: [], productos: [] }) : ruta.startsWith('/api/admin/gastos') ? json({ error: 'sesion_no_valida' }, 401) : json({ no_leidas: 0 }));
    const fixture = await entrar(solicitar as typeof fetch);
    fixture.componentInstance.ir('gastos');
    fixture.detectChanges();
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.autenticado()).toBe(false); });
    expect(fixture.componentInstance.credencialPedidos()).toBe('');
    expect(fixture.nativeElement.querySelector('app-admin-gastos')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Inicie sesión nuevamente');
  });

  it('no cambia de sección mientras una operación está en curso', async () => {
    const solicitar = vi.fn(async (ruta: string) => ruta === '/api/admin/sesion' ? json({ token: 'ficticio' }) : ruta === '/api/admin/catalogo' ? json({ categorias: [], productos: [] }) : json({ no_leidas: 0 }));
    const fixture = await entrar(solicitar as typeof fetch);
    fixture.componentInstance.ir('ventas');
    fixture.detectChanges();
    fixture.componentInstance.pedidoOcupado.set(true);
    fixture.componentInstance.ir('perdidas');
    expect(window.location.pathname).toBe('/ventas');
  });
});
