import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminDashboardComponent } from './admin-dashboard.component';

const json = (valor: object, status = 200) => new Response(JSON.stringify(valor), { status });
const cabecera = { periodo: { desde: '2026-12-01', hasta: '2027-01-01' }, zona: 'America/Guayaquil', actualizado_en: '2026-12-23T16:00:00.000Z' };
const base = { ...cabecera, productos_registrados: 4, pedidos_recibidos: 2, pedidos_operativos: 1, pedidos_pendientes: 3, existencias_bajas: { agotados: 1, bajo_minimo: 2 }, pedidos_recientes: [{ id_pedido: '12', codigo: 'PED-12', estado: 'confirmado', fecha_pedido: cabecera.actualizado_en, total: '17.50' }] };
const finanzas = { finanzas_disponible: true, ventas: { cantidad: 2, total_vendido: '17.50' }, utilidad_bruta: '7.22', iva: '2.28', perdidas: { valor: '4.00' }, saldo_domicilios: '-2.00' };
afterEach(() => vi.unstubAllGlobals());

async function abrir(respuesta: object) {
  vi.stubGlobal('fetch', vi.fn(async () => json(respuesta)));
  const fixture = TestBed.createComponent(AdminDashboardComponent);
  fixture.componentRef.setInput('token', 'ficticio');
  fixture.componentInstance.periodo.set(cabecera.periodo);
  fixture.detectChanges();
  await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.estado()).toBe('listo'); });
  return fixture.nativeElement as HTMLElement;
}

describe('Dashboard: indicadores financieros', () => {
  it('muestra ventas del período, utilidad bruta, IVA, pérdidas y saldo de domicilios cuando finanzas_disponible es true y conserva lo existente', async () => {
    const html = await abrir({ ...base, ...finanzas });
    const texto = html.textContent ?? '';
    expect(texto).toContain('Ventas del período');
    expect(texto).toContain('USD 17.50');
    expect(texto).toContain('Utilidad bruta');
    expect(texto).toContain('USD 7.22');
    expect(texto).toContain('USD 2.28');
    expect(texto).toContain('Pérdidas valoradas');
    expect(texto).toContain('USD 4.00');
    expect(texto).toContain('Saldo de domicilios');
    expect(texto).toContain('USD -2.00');
    expect(texto).toContain('no incluye luz, refrigeración ni servicios básicos');
    expect(texto).not.toContain('Indicadores financieros no disponibles');
    expect(texto).toContain('Pedidos recibidos');
    expect(texto).toContain('PED-12');
  });

  it('con finanzas_disponible false muestra el aviso sin tratarlo como error y sin cifras financieras', async () => {
    const vistaPrevia = { ...base, finanzas_disponible: false, ventas: { cantidad: 9, total_vendido: '99.00' }, utilidad_bruta: '1.00' };
    const html = await abrir(vistaPrevia);
    expect(html.textContent).toContain('Indicadores financieros no disponibles');
    expect(html.textContent).not.toContain('99.00');
    expect(html.textContent).not.toContain('Ventas del período');
    expect(html.querySelector('[role="alert"]')).toBeNull();
    expect(html.textContent).toContain('Pedidos operativos');
  });
});
