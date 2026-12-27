import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PanelComponent } from './panel.component';

const json = (v: object, estado = 200) => new Response(JSON.stringify(v), { status: estado });
afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

describe('Enlace de notificaciones del panel con dobles HTTP', () => {
  it('consulta el contador al entrar y muestra «Notificaciones (N)» sin sondeo', async () => {
    const solicitar = vi.fn(async (ruta: string) => ruta === '/api/admin/sesion' ? json({ token: 'ficticio' }) : ruta === '/api/admin/catalogo' ? json({ categorias: [], productos: [] }) : ruta.startsWith('/api/admin/notificaciones?pagina=1&limite=1') ? json({ datos: [], paginacion: { pagina: 1, limite: 1, total: 3 }, no_leidas: 3 }) : json({ datos: [], paginacion: { pagina: 1, limite: 20, total: 0 }, no_leidas: 3 }));
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(PanelComponent);
    fixture.componentInstance.intro.set(false);
    fixture.detectChanges();
    const formulario = fixture.nativeElement.querySelector('.formulario-acceso form') as HTMLFormElement;
    (formulario.elements.namedItem('correo') as HTMLInputElement).value = 'admin@example.invalid';
    (formulario.elements.namedItem('contrasena') as HTMLInputElement).value = 'ficticia';
    formulario.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.autenticado()).toBe(true); });
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.noLeidasNotificaciones()).toBe(3); });
    expect(fixture.nativeElement.textContent).toContain('Notificaciones (3)');
    expect(solicitar.mock.calls.filter(([ruta]) => (ruta as string).startsWith('/api/admin/notificaciones?pagina=1&limite=1'))).toHaveLength(1);

    fixture.componentInstance.ir('notificaciones');
    fixture.detectChanges();
    expect(window.location.pathname).toBe('/notificaciones');
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.noLeidasNotificaciones()).toBe(3); });
    expect(fixture.nativeElement.textContent).toContain('Notificaciones (3)');
  });

  it('actualiza el contador tras marcar todas como leídas sin volver a consultar en segundo plano', async () => {
    let yaMarcadas = false;
    const solicitar = vi.fn(async (ruta: string) => {
      if (ruta === '/api/admin/sesion') return json({ token: 'ficticio' });
      if (ruta === '/api/admin/catalogo') return json({ categorias: [], productos: [] });
      if (ruta === '/api/admin/notificaciones/lectura') { yaMarcadas = true; return json({ actualizadas: 2 }); }
      return json({ datos: [], paginacion: { pagina: 1, limite: 20, total: 0 }, no_leidas: yaMarcadas ? 0 : 2 });
    });
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(PanelComponent);
    fixture.componentInstance.intro.set(false);
    fixture.detectChanges();
    const formulario = fixture.nativeElement.querySelector('.formulario-acceso form') as HTMLFormElement;
    (formulario.elements.namedItem('correo') as HTMLInputElement).value = 'admin@example.invalid';
    (formulario.elements.namedItem('contrasena') as HTMLInputElement).value = 'ficticia';
    formulario.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.autenticado()).toBe(true); });
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.noLeidasNotificaciones()).toBe(2); });
    fixture.componentInstance.ir('notificaciones');
    fixture.detectChanges();
    let boton: HTMLButtonElement | undefined;
    await vi.waitFor(() => {
      fixture.detectChanges();
      boton = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button')).find(b => b.textContent?.trim() === 'Marcar todas como leídas') as HTMLButtonElement | undefined;
      expect(boton).not.toBeUndefined();
    });
    boton!.click();
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.noLeidasNotificaciones()).toBe(0); });
    expect(fixture.nativeElement.textContent).toContain('Notificaciones');
    expect(fixture.nativeElement.textContent).not.toContain('Notificaciones (');
  });

  it('restablece el contador a 0 al cerrar sesión por un 401 de la bandeja', async () => {
    const solicitar = vi.fn(async (ruta: string) => {
      if (ruta === '/api/admin/sesion') return json({ token: 'ficticio' });
      if (ruta === '/api/admin/catalogo') return json({ categorias: [], productos: [] });
      if (ruta === '/api/admin/productos-destacados') return json({ ids: [] });
      if (ruta.startsWith('/api/admin/notificaciones?pagina=1&limite=1')) return json({ datos: [], paginacion: { pagina: 1, limite: 1, total: 2 }, no_leidas: 2 });
      return json({ error: 'sesion_no_valida' }, 401);
    });
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(PanelComponent);
    fixture.componentInstance.intro.set(false);
    fixture.detectChanges();
    const formulario = fixture.nativeElement.querySelector('.formulario-acceso form') as HTMLFormElement;
    (formulario.elements.namedItem('correo') as HTMLInputElement).value = 'admin@example.invalid';
    (formulario.elements.namedItem('contrasena') as HTMLInputElement).value = 'ficticia';
    formulario.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.autenticado()).toBe(true); });
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.noLeidasNotificaciones()).toBe(2); });
    fixture.componentInstance.ir('notificaciones');
    fixture.detectChanges();
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.autenticado()).toBe(false); });
    expect(fixture.componentInstance.noLeidasNotificaciones()).toBe(0);
    expect(fixture.componentInstance.credencialPedidos()).toBe('');
  });
});
