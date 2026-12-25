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
const consumo = { mes: '2026-12', consumido_usd: '0.000000', reservado_usd: '0.000000', limite_alerta_usd: '4.00', limite_bloqueo_usd: '5.00', estado: 'normal', consultas_por_asistente: [{ asistente: 'aac-001', consultas: 0 }] };

describe('Navegación del panel hacia Consumo de asistentes', () => {
  it('muestra el enlace «Consumo de asistentes», abre /asistentes y carga el consumo', async () => {
    const solicitar = vi.fn(async (ruta: string) => ruta === '/api/admin/asistentes/consumo' ? json(consumo) : base(ruta));
    const fixture = await entrar(solicitar as typeof fetch);
    const boton = Array.from(fixture.nativeElement.querySelectorAll('nav button')).find(b => (b as HTMLButtonElement).textContent?.trim() === 'Consumo de asistentes') as HTMLButtonElement;
    expect(boton).toBeTruthy();
    boton.click();
    fixture.detectChanges();
    expect(window.location.pathname).toBe('/asistentes');
    expect(fixture.componentInstance.seccion()).toBe('asistentes');
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.nativeElement.querySelector('app-admin-asistentes-consumo')).not.toBeNull(); });
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.nativeElement.textContent).toContain('Consumo de asistentes'); expect(fixture.nativeElement.textContent).toContain('Estado: Normal'); });
    expect(solicitar.mock.calls.some(c => String(c[0]) === '/api/admin/asistentes/consumo')).toBe(true);
  });

  it('vuelve al acceso ante un 401 del consumo', async () => {
    const solicitar = vi.fn(async (ruta: string) => ruta === '/api/admin/asistentes/consumo' ? json({ error: 'sesion_no_valida' }, 401) : base(ruta));
    const fixture = await entrar(solicitar as typeof fetch);
    fixture.componentInstance.ir('asistentes');
    fixture.detectChanges();
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.autenticado()).toBe(false); });
    expect(fixture.componentInstance.credencialPedidos()).toBe('');
    expect(fixture.nativeElement.querySelector('app-admin-asistentes-consumo')).toBeNull();
  });
});
