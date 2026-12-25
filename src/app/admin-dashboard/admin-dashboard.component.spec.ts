import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminDashboardComponent } from './admin-dashboard.component';

const json = (valor: object, status = 200) => new Response(JSON.stringify(valor), { status });
const cabecera = { periodo: { desde: '2026-12-01', hasta: '2027-01-01' }, zona: 'America/Guayaquil', actualizado_en: '2026-12-23T16:00:00.000Z' };
const datos = { ...cabecera, productos_registrados: 4, pedidos_recibidos: 2, pedidos_operativos: 1, pedidos_pendientes: 3, existencias_bajas: { agotados: 1, bajo_minimo: 2 }, pedidos_recientes: [{ id_pedido: '12', codigo: 'PED-12', estado: 'cancelado', fecha_pedido: cabecera.actualizado_en, total: '17.50' }] };
afterEach(() => vi.unstubAllGlobals());

describe('Dashboard con dobles HTTP', () => {
  it('muestra contadores distintos, cancelados incluidos, pedidos recientes y refresco manual sin ventas falsas', async () => {
    const solicitar = vi.fn(async () => json(datos));
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(AdminDashboardComponent);
    fixture.componentRef.setInput('token', 'ficticio');
    fixture.componentInstance.periodo.set(cabecera.periodo);
    fixture.detectChanges();
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.estado()).toBe('listo'); });
    const html = fixture.nativeElement as HTMLElement;
    expect(html.textContent).toContain('Pedidos recibidos');
    expect(html.textContent).toContain('Incluye cancelados');
    expect(html.textContent).toContain('Pedidos operativos');
    expect(html.textContent).toContain('PED-12');
    expect(html.textContent).toContain('Indicadores financieros no disponibles');
    expect(html.textContent).not.toContain('Utilidad bruta');
    expect(html.querySelector('table caption')?.textContent).toContain('Últimos pedidos');
    expect(html.querySelector('button[type="button"]')).not.toBeNull();
    (html.querySelector('button[type="button"]') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(solicitar).toHaveBeenCalledTimes(2);
  });
  it('reporta 400 local, 403 sin datos y 503 con recuperación, sin exponer la respuesta vieja', async () => {
    let status = 200;
    const solicitar = vi.fn(async () => status === 200 ? json(datos) : json({ error: status === 403 ? 'sin_permiso' : 'no_disponible' }, status));
    vi.stubGlobal('fetch', solicitar);
    const fixture = TestBed.createComponent(AdminDashboardComponent);
    fixture.componentRef.setInput('token', 'ficticio');
    fixture.componentInstance.periodo.set(cabecera.periodo);
    fixture.detectChanges();
    await fixture.whenStable();
    const form = fixture.nativeElement.querySelector('form') as HTMLFormElement;
    (form.elements.namedItem('desde') as HTMLInputElement).value = '2026-02-30';
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(fixture.componentInstance.error()).toContain('no son válidos');
    expect(solicitar).toHaveBeenCalledTimes(1);
    status = 403;
    await fixture.componentInstance.cargar();
    expect(fixture.componentInstance.estado()).toBe('sin_permiso');
    expect(fixture.componentInstance.datos()).toBeNull();
    status = 503;
    await fixture.componentInstance.cargar();
    expect(fixture.componentInstance.error()).toContain('no está disponible');
    expect(fixture.componentInstance.estado()).toBe('error');
  });
  it('emite sesión vencida en 401 sin conservar indicadores', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'sesion_no_valida' }, 401)));
    const fixture = TestBed.createComponent(AdminDashboardComponent);
    fixture.componentRef.setInput('token', 'ficticio');
    const vencida = vi.fn();
    fixture.componentInstance.sesionVencida.subscribe(vencida);
    fixture.detectChanges();
    await vi.waitFor(() => expect(vencida).toHaveBeenCalledOnce());
    expect(fixture.componentInstance.datos()).toBeNull();
  });
});
