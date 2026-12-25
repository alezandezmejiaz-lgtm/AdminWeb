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

const base = (ruta: string) => ruta === '/api/admin/sesion' ? json({ token: 'ficticio' }) : ruta === '/api/admin/catalogo' ? json({ categorias: [], productos: [] }) : json({ no_leidas: 0 });

describe('Navegación del panel hacia Soporte', () => {
  it('muestra el enlace «Soporte», abre /soporte y carga la bandeja', async () => {
    const solicitar = vi.fn(async (ruta: string) => ruta.startsWith('/api/admin/soporte/solicitudes') ? json({ datos: [], paginacion: { pagina: 1, limite: 20, total: 0 } }) : base(ruta));
    const fixture = await entrar(solicitar as typeof fetch);
    const boton = Array.from(fixture.nativeElement.querySelectorAll('nav button')).find(b => (b as HTMLButtonElement).textContent?.trim() === 'Soporte') as HTMLButtonElement;
    expect(boton).toBeTruthy();
    boton.click();
    fixture.detectChanges();
    expect(window.location.pathname).toBe('/soporte');
    expect(fixture.componentInstance.seccion()).toBe('soporte');
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.nativeElement.querySelector('app-admin-soporte')).not.toBeNull(); });
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.nativeElement.textContent).toContain('No hay solicitudes de soporte'); });
    expect(solicitar.mock.calls.some(c => String(c[0]).startsWith('/api/admin/soporte/solicitudes?'))).toBe(true);
  });

  it('vuelve al acceso ante un 401 de la bandeja y bloquea la navegación mientras se confirma', async () => {
    const solicitar = vi.fn(async (ruta: string) => ruta.startsWith('/api/admin/soporte/solicitudes') ? json({ error: 'sesion_no_valida' }, 401) : base(ruta));
    const fixture = await entrar(solicitar as typeof fetch);
    fixture.componentInstance.ir('soporte');
    fixture.detectChanges();
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.autenticado()).toBe(false); });
    expect(fixture.componentInstance.credencialPedidos()).toBe('');
    expect(fixture.nativeElement.querySelector('app-admin-soporte')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Inicie sesión nuevamente');
  });

  it('no cambia de sección mientras una operación de soporte está en curso', async () => {
    const solicitar = vi.fn(async (ruta: string) => ruta.startsWith('/api/admin/soporte/solicitudes') ? json({ datos: [], paginacion: { pagina: 1, limite: 20, total: 0 } }) : base(ruta));
    const fixture = await entrar(solicitar as typeof fetch);
    fixture.componentInstance.ir('soporte');
    fixture.detectChanges();
    fixture.componentInstance.pedidoOcupado.set(true);
    fixture.componentInstance.ir('catalogo');
    expect(window.location.pathname).toBe('/soporte');
  });
});
